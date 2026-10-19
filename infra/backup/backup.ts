// E6 (RNF-14) — Respaldo lógico: pg_dump -Fc → B2 (bucket privado de respaldos, D-12).
// Retención ≈ 7 diarios + 4 semanales: siempre pg/daily/ y, los domingos (UTC), una copia en pg/weekly/.
// El borrado lo hace la regla de ciclo de vida del bucket (infra/b2/setup.ts), no este script.
//   npx tsx infra/backup/backup.ts [--local-only] [--db alt]
//   (programado: infra/backup/github-workflow-backup.yml)
// pg_dump corre en un contenedor postgres:<versión del servidor> para no instalar nada y evitar
// desajustes (pg_dump debe ser de versión ≥ al servidor). Usa la conexión DIRECTA, no el pooler.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import pg from "pg";
import { AwsClient } from "aws4fetch";
import { CsvWriter } from "../../bench/lib/csv.ts";
import { flag, need, opt } from "../../bench/lib/env.ts";
import { newRunId, origin } from "../../bench/lib/meta.ts";

const url = opt("db") === "alt" ? need("ALT_DATABASE_URL_DIRECT") : need("DATABASE_URL_DIRECT");
const c = new pg.Client({ connectionString: url });
await c.connect();
const major = Math.floor(Number((await c.query("select current_setting('server_version_num') as v")).rows[0].v) / 10000);
const counts = (await c.query("select (select count(*) from piece)::int as pieces, (select count(*) from piece_identifier)::int as identifiers")).rows[0];
await c.end();

// Dentro del contenedor, "localhost" es el propio contenedor: para la BD local se usa host.docker.internal.
const dockerUrl = url.replace(/@(localhost|127\.0\.0\.1)([:/])/, "@host.docker.internal$2");
const file = path.join(os.tmpdir(), `mapache-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`);
const t0 = performance.now();
// --no-owner/--no-privileges: Neon y Supabase tienen roles propios que no existen en la BD de restauración.
const r = spawnSync("docker", ["run", "--rm", `postgres:${major}`, "pg_dump", "-Fc", "--no-owner", "--no-privileges", dockerUrl], { maxBuffer: 2 ** 31 });
if (r.status !== 0) throw new Error(`pg_dump falló: ${r.stderr.toString().slice(0, 500)}`);
fs.writeFileSync(file, r.stdout);
const dumpMs = performance.now() - t0;
const bytes = fs.statSync(file).size;

const bucket = process.env.S3_BUCKET_BACKUPS || "mapache-lab-backups";
const key = `pg/daily/${path.basename(file)}`;
let uploadMs = NaN;
let weekly: string | null = null;
if (!flag("local-only")) {
  const aws = new AwsClient({ accessKeyId: need("S3_ACCESS_KEY_ID"), secretAccessKey: need("S3_SECRET_ACCESS_KEY"), service: "s3", region: need("S3_REGION") });
  const base = `${need("S3_ENDPOINT").replace(/\/$/, "")}/${bucket}`;
  const t1 = performance.now();
  const res = await aws.fetch(`${base}/${key}`, { method: "PUT", body: fs.readFileSync(file) });
  if (!res.ok) throw new Error(`subida a B2: ${res.status} ${await res.text()}`);
  uploadMs = performance.now() - t1;
  if (new Date().getUTCDay() === 0 || flag("weekly")) {
    // Copia del lado del servidor (CopyObject): no vuelve a subir el archivo.
    weekly = key.replace("pg/daily/", "pg/weekly/");
    const cp = await aws.fetch(`${base}/${weekly}`, { method: "PUT", headers: { "x-amz-copy-source": `/${bucket}/${key}` } });
    if (!cp.ok) throw new Error(`copia semanal: ${cp.status} ${await cp.text()}`);
  }
}
const o = await origin();
const csv = new CsvWriter("e6_backup.csv", newRunId("E6-backup"), o.label, `infra/backup/backup.ts ${process.argv.slice(2).join(" ")}`);
const w = (metrica: string, valor: number | string, unidad: string) =>
  csv.write({ experimento: "E6", objetivo: new URL(url).hostname.endsWith(".neon.tech") ? "neon" : new URL(url).hostname, config: { pgMajor: major, ...counts }, metrica, muestra: 1, valor, unidad });
w("dump_ms", dumpMs.toFixed(0), "ms");
w("dump_bytes", bytes, "bytes");
if (Number.isFinite(uploadMs)) w("upload_ms", uploadMs.toFixed(0), "ms");
console.log(
  JSON.stringify({
    file,
    s3: Number.isFinite(uploadMs) ? `${bucket}/${key}` : null,
    weekly,
    pgMajor: major,
    mb: +(bytes / 1048576).toFixed(1),
    dumpS: +(dumpMs / 1000).toFixed(1),
    uploadS: Number.isFinite(uploadMs) ? +(uploadMs / 1000).toFixed(1) : null,
    counts,
  }),
);
