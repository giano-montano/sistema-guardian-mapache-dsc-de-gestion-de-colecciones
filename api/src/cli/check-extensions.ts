// Filtro excluyente de proveedores de PostgreSQL (AGENTS.md): JSONB + GIN, pg_trgm, unaccent,
// FTS 'spanish', CTE recursivas y transacciones. pgvector se reporta, pero no excluye.
// Se ejecuta con una conexión directa y NO deja nada creado (todo dentro de una transacción revertida).
//
// Uso: DATABASE_URL_DIRECT=... npm run check-extensions -w api  [-- --csv results/raw/e2_extensions.csv --target neon]
import * as fs from "node:fs";
import * as path from "node:path";
import pg from "pg";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL_DIRECT");
const c = new pg.Client({ connectionString: url });
await c.connect();

const checks: [string, string, boolean][] = [
  ["transacciones", "select 1", true],
  ["jsonb_gin", "create temp table t_j (d jsonb); create index on t_j using gin (d jsonb_path_ops); insert into t_j values ('{\"a\":1}'); select count(*) from t_j where d @> '{\"a\":1}'", true],
  ["pg_trgm", "create extension if not exists pg_trgm; select similarity('retablo', 'retablos')", true],
  ["unaccent", "create extension if not exists unaccent; select unaccent('Cerámica')", true],
  ["fts_spanish", "select to_tsvector('spanish', 'cerámicas vidriadas') @@ to_tsquery('spanish', 'ceramica | vidriada')", true],
  ["cte_recursiva", "with recursive r(n) as (select 1 union all select n + 1 from r where n < 5) select count(*) from r", true],
  ["pgvector", "create extension if not exists vector; select '[1,2,3]'::vector <=> '[1,2,4]'::vector", false],
  ["pgvector_hnsw", "create temp table t_v (e vector(3)); create index on t_v using hnsw (e vector_cosine_ops); select 1", false],
];

const results: { check: string; ok: boolean; required: boolean; detail: string }[] = [];
const version = (await c.query("select version() as v, current_setting('server_version_num') as n")).rows[0];
for (const [name, sql, required] of checks) {
  try {
    await c.query("begin");
    const r = await c.query(sql);
    const last = Array.isArray(r) ? r[r.length - 1] : r;
    results.push({ check: name, ok: true, required, detail: JSON.stringify(last.rows?.[0] ?? {}) });
  } catch (e) {
    results.push({ check: name, ok: false, required, detail: (e as Error).message });
  } finally {
    await c.query("rollback").catch(() => {});
  }
}
const avail = await c.query(`select name, default_version, installed_version from pg_available_extensions where name in ('pg_trgm','unaccent','vector','pg_stat_statements') order by 1`);
await c.end();

const pass = results.filter((r) => r.required).every((r) => r.ok);
console.log(`${version.v}\n`);
for (const r of results) console.log(`${r.ok ? "✓" : r.required ? "✗" : "–"} ${r.check.padEnd(14)} ${r.ok ? "" : r.detail}`);
console.log(`\ndisponibles: ${avail.rows.map((r) => `${r.name}@${r.default_version}`).join(", ")}`);
console.log(`\nFILTRO EXCLUYENTE: ${pass ? "PASA" : "NO PASA"}`);

const csv = opt("--csv");
if (csv) {
  const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), csv);
  const head = "fecha_utc,run_id,experimento,objetivo,origen,region,config,metrica,muestra,valor,unidad,comando\n";
  if (!fs.existsSync(file)) fs.writeFileSync(file, head);
  const ts = new Date().toISOString();
  const target = opt("--target") ?? new URL(url).hostname;
  const lines = results.map(
    (r, i) => `${ts},ext-${ts},E2,${target},local,,pg${version.n},${r.check},${i + 1},${r.ok ? 1 : 0},bool,npm run check-extensions -w api`,
  );
  fs.appendFileSync(file, lines.join("\n") + "\n");
}
process.exitCode = pass ? 0 : 1;
