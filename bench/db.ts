// E2 — PostgreSQL directo, sin la API de por medio.
//
//   npx tsx bench/db.ts cold    --db neon [--wait-idle]   primera consulta tras escalar a cero (connect + SELECT 1 + consulta real)
//   npx tsx bench/db.ts pooler  --db neon --n 200         prepared statements con nombre: pooler vs directa
//   npx tsx bench/db.ts warm    --db neon --n 100         conexión caliente: SELECT 1 y by-code
//
// --db neon usa DATABASE_URL / DATABASE_URL_DIRECT; --db alt usa ALT_DATABASE_URL / ALT_DATABASE_URL_DIRECT.
// Ojo: desde Lima esto mide red Lima→Virginia + BD. La cifra que importa para RNF-04 es la que
// reporta el servidor (Server-Timing dbconn/db) desde la región del runtime; esta sirve para aislar la BD.
import pg from "pg";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, need, opt } from "./lib/env.ts";
import { request, json } from "./lib/http.ts";
import { acquireLock, newRunId, origin, saveRun, sleep } from "./lib/meta.ts";
import { fmt, summary } from "./lib/stats.ts";

const cmd = args[0];
const dbName = opt("db", "neon")!;
const pooled = dbName === "alt" ? need("ALT_DATABASE_URL") : need("DATABASE_URL");
const direct = dbName === "alt" ? need("ALT_DATABASE_URL_DIRECT") : need("DATABASE_URL_DIRECT");
const n = Number(opt("n", "100"));
const runId = newRunId(`E2-db-${cmd}-${dbName}`);
acquireLock(runId);
const o = await origin();
saveRun(runId, { cmd, dbName, n, origin: o, hosts: { pooled: new URL(pooled).hostname, direct: new URL(direct).hostname } });
const csv = new CsvWriter("e2_db.csv", runId, o.label, `bench/db.ts ${args.join(" ")}`);

async function neonState() {
  if (dbName !== "neon" || !process.env.NEON_API_KEY) return "n/d";
  const r = await request(`https://console.neon.tech/api/v2/projects/${need("NEON_PROJECT_ID")}/endpoints`, { headers: { authorization: `Bearer ${need("NEON_API_KEY")}` } });
  return r.ok ? (json<{ endpoints: { type: string; current_state: string }[] }>(r).endpoints.find((e) => e.type === "read_write")?.current_state ?? "?") : `error_${r.status}`;
}

async function timedConnect(url: string) {
  const t0 = performance.now();
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 60_000 });
  await c.connect();
  const tConn = performance.now() - t0;
  const t1 = performance.now();
  await c.query("select 1");
  const tSel = performance.now() - t1;
  const t2 = performance.now();
  await c.query(`select p.id from piece_identifier pi join piece p on p.id = pi.piece_id where pi.value_normalized = $1`, ["I1"]);
  const tReal = performance.now() - t2;
  await c.end();
  return { tConn, tSel, tReal };
}

if (cmd === "cold") {
  // Espera a que Neon declare la compute "idle" (5 min sin actividad en Free) y mide la primera conexión.
  if (flag("wait-idle")) {
    process.stdout.write("esperando a que la BD esté idle");
    for (let i = 0; i < 40 && (await neonState()) !== "idle"; i++) {
      process.stdout.write(".");
      await sleep(30_000);
    }
    console.log();
  }
  for (const [label, url] of [
    ["pooler", pooled],
    ["directa", direct],
  ] as const) {
    const state = await neonState();
    const r = await timedConnect(url);
    const cfg = { db: dbName, conn: label, stateBefore: state };
    for (const [k, v] of Object.entries(r)) csv.write({ experimento: "E2", objetivo: dbName, config: cfg, metrica: k, muestra: 1, valor: v.toFixed(1), unidad: "ms" });
    console.log(`${label.padEnd(8)} estado_antes=${state.padEnd(7)} connect=${r.tConn.toFixed(0)}ms select1=${r.tSel.toFixed(0)}ms consulta=${r.tReal.toFixed(0)}ms`);
  }
} else if (cmd === "pooler") {
  // pg con { name } usa el protocolo extendido con statement con nombre. A través de PgBouncer en modo
  // transacción solo funciona si el pooler soporta prepared statements (max_prepared_statements > 0).
  for (const [label, url] of [
    ["pooler", pooled],
    ["directa", direct],
  ] as const) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    const lat: number[] = [];
    let errors = 0;
    let firstError = "";
    await Promise.all(
      Array.from({ length: 5 }, async (_, w) => {
        for (let i = w; i < n; i += 5) {
          const t0 = performance.now();
          try {
            await pool.query({ name: "lab_by_code", text: `select p.id from piece_identifier pi join piece p on p.id = pi.piece_id where pi.value_normalized = $1`, values: [`I${1 + i}`] });
            lat.push(performance.now() - t0);
          } catch (e) {
            errors++;
            firstError ||= (e as Error).message;
          }
        }
      }),
    );
    await pool.end();
    const s = summary(lat);
    const cfg = { db: dbName, conn: label, namedStatements: true, workers: 5 };
    csv.write({ experimento: "E2", objetivo: dbName, config: cfg, metrica: "named_stmt_errors", muestra: 1, valor: errors, unidad: "count" });
    lat.forEach((v, i) => csv.write({ experimento: "E2", objetivo: dbName, config: cfg, metrica: "named_stmt_ms", muestra: i + 1, valor: v.toFixed(1), unidad: "ms" }));
    console.log(`${label.padEnd(8)} n=${s.n} p50=${fmt(s.p50)}ms p95=${fmt(s.p95)}ms errores=${errors} ${firstError ? `(${firstError})` : ""}`);
  }
} else if (cmd === "warm") {
  const c = new pg.Client({ connectionString: pooled });
  await c.connect();
  const lat: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await c.query("select 1");
    lat.push(performance.now() - t0);
  }
  await c.end();
  const s = summary(lat);
  lat.forEach((v, i) => csv.write({ experimento: "E2", objetivo: dbName, config: { db: dbName, conn: "pooler" }, metrica: "select1_warm_ms", muestra: i + 1, valor: v.toFixed(1), unidad: "ms" }));
  console.log(`select 1 caliente desde ${o.label}: p50=${fmt(s.p50)}ms p95=${fmt(s.p95)}ms (≈ RTT Lima→BD)`);
} else {
  console.log("uso: bench/db.ts cold|pooler|warm --db neon|alt");
}
console.log(`CSV: ${csv.file}`);
