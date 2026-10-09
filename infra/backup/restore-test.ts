// E6 (RNF-14) — Restauración COMPLETA en una BD vacía y verificación.
//   npx tsx infra/backup/restore-test.ts --file <ruta.dump>     |     --latest  (baja el último de R2)
// Levanta el servicio "restore" de docker-compose (pgvector/pgvector:pg17, puerto 5434), restaura con
// pg_restore y verifica conteos y que la búsqueda de texto funcione (columna generada + índices).
// La duración es el tiempo de restauración de referencia (RTO del procedimiento).
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import pg from "pg";
import { AwsClient } from "aws4fetch";
import { CsvWriter } from "../../bench/lib/csv.ts";
import { ROOT, flag, need, opt } from "../../bench/lib/env.ts";
import { newRunId, origin, sleep } from "../../bench/lib/meta.ts";

let file = opt("file");
if (flag("latest")) {
  const aws = new AwsClient({ accessKeyId: need("R2_ACCESS_KEY_ID"), secretAccessKey: need("R2_SECRET_ACCESS_KEY"), service: "s3", region: "auto" });
  const bucket = process.env.R2_BUCKET_BACKUPS || "mapache-lab-backups";
  const base = `https://${need("CLOUDFLARE_ACCOUNT_ID")}.r2.cloudflarestorage.com/${bucket}`;
  const list = await (await aws.fetch(`${base}?list-type=2&prefix=pg/`)).text();
  const keys = [...list.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]).sort();
  if (!keys.length) throw new Error("no hay respaldos en R2");
  file = path.join(os.tmpdir(), path.basename(keys.at(-1)!));
  fs.writeFileSync(file, Buffer.from(await (await aws.fetch(`${base}/${keys.at(-1)}`)).arrayBuffer()));
}
if (!file || !fs.existsSync(file)) throw new Error("uso: restore-test.ts --file <dump> | --latest");

const composeArgs = ["compose", "-f", path.join(ROOT, "docker-compose.yml"), "--profile", "restore"];
execFileSync("docker", [...composeArgs, "rm", "-sf", "restore"], { stdio: "ignore" });
execFileSync("docker", [...composeArgs, "up", "-d", "restore"], { stdio: "ignore" });
const target = "postgres://lab:lab@localhost:5434/restore";
for (let i = 0; i < 60; i++) {
  try {
    const c = new pg.Client({ connectionString: target });
    await c.connect();
    await c.end();
    break;
  } catch {
    await sleep(1000);
  }
}
const t0 = performance.now();
const r = spawnSync("docker", [...composeArgs, "exec", "-T", "restore", "pg_restore", "--no-owner", "--no-privileges", "--exit-on-error", "-U", "lab", "-d", "restore"], {
  input: fs.readFileSync(file),
  maxBuffer: 2 ** 30,
});
const restoreMs = performance.now() - t0;
const c = new pg.Client({ connectionString: target });
await c.connect();
const after = (await c.query("select (select count(*) from piece)::int as pieces, (select count(*) from piece_identifier)::int as identifiers, (select count(*) from piece where search_tsv is null)::int as tsv_null")).rows[0];
// pg_restore corre con search_path vacío: si las funciones no estuvieran calificadas, aquí fallaría.
const fts = (await c.query("select count(*)::int as n from piece where search_tsv @@ websearch_to_tsquery('spanish', 'madera')")).rows[0].n;
const newRow = await c
  .query("insert into thesaurus_term (label) values ('Prueba restauración') returning label_norm")
  .then((x) => x.rows[0].label_norm)
  .catch((e: Error) => `ERROR: ${e.message}`);
await c.end();
const ok = r.status === 0 && after.pieces > 0 && after.tsv_null === 0 && fts > 0 && !String(newRow).startsWith("ERROR");
const o = await origin();
const csv = new CsvWriter("e6_backup.csv", newRunId("E6-restore"), o.label, `infra/backup/restore-test.ts ${process.argv.slice(2).join(" ")}`);
const rows: [string, number | string, string][] = [
  ["restore_ms", restoreMs.toFixed(0), "ms"],
  ["restored_pieces", after.pieces, "rows"],
  ["fts_hits_after_restore", fts, "rows"],
  ["restore_ok", ok ? 1 : 0, "bool"],
];
for (const [m, v, u] of rows) csv.write({ experimento: "E6", objetivo: "restore-local", config: { file: path.basename(file) }, metrica: m, muestra: 1, valor: v, unidad: u });
console.log(JSON.stringify({ ok, restoreS: +(restoreMs / 1000).toFixed(1), ...after, fts, insertAfterRestore: newRow, stderr: r.stderr.toString().slice(0, 400) }));
console.log(ok ? "RNF-14 restauración: PASA" : "RNF-14 restauración: NO PASA");
