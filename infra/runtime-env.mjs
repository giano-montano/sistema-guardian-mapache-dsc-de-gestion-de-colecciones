// Arma las variables de entorno de un runtime a partir de .env, sin imprimirlas en la terminal
// (la salida va a un archivo temporal o a la API de Render). La misma lista para ambos runtimes:
// lo único que cambia es RUNTIME_NAME y la URL pública.
//   node infra/runtime-env.mjs yaml cloudrun https://xxx.run.app   → env-vars-file de gcloud
//   node infra/runtime-env.mjs json render   https://xxx.onrender.com → envVars de la API de Render
//   node infra/runtime-env.mjs json vercel   https://xxx.vercel.app   → variables del proyecto de Vercel
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const [format, runtime, url] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.resolve(root, process.env.ENV_FILE || ".env");
const env = {};
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  // "KEY=   # comentario" es un valor vacío (así viene .env.example).
  if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/(^|\s+)#.*$/, "").replace(/^["']|["']$/g, "");
}
const KEYS = [
  "DATABASE_URL", "DATABASE_URL_DIRECT", "DB_POOL_MAX", "DB_NAMED_STATEMENTS", "DB_STATEMENT_TIMEOUT_MS",
  "BETTER_AUTH_SECRET", "AUTH_COOKIE_CACHE",
  "MEDIA_TOKEN_SECRET", "MEDIA_TOKEN_TTL_SECONDS", "MEDIA_WORKER_URL",
  "IMPORT_MODE", "PARSE_IN_WORKER", "IMPORT_CHUNK_SIZE", "IMPORT_LEASE_SECONDS", "AUDIT_IMPORT", "COMPRESS",
  "INTERNAL_TASK_TOKEN", "LAB_ADMIN_TOKEN",
  "GCP_PROJECT_ID", "GCP_REGION", "CLOUD_TASKS_QUEUE", "CLOUD_RUN_JOB_NAME",
  "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_AI_TOKEN",
  "S3_ENDPOINT", "S3_REGION", "S3_BUCKET_MEDIA", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "MEDIA_QUOTA_BYTES",
  "EMBEDDINGS_PROVIDER", "EMBEDDINGS_API_KEY", "EMBEDDINGS_MODEL", "EMBEDDINGS_DIM",
  "VECTOR_SERVICE", "VECTOR_SERVICE_URL", "VECTOR_SERVICE_API_KEY", "VECTOR_SERVICE_INDEX",
];
const out = { RUNTIME_NAME: runtime, LAB_ALLOW_CRASH: "1", LAB_ALLOW_RESET: "1", RESUME_ON_BOOT: "1" };
for (const k of KEYS) if (env[k]) out[k] = env[k];
if (url) Object.assign(out, { BETTER_AUTH_URL: url, SELF_URL: url });
if (runtime === "cloudrun") out.CLOUD_RUN_JOB_NAME ??= "mapache-lab-import";
if (runtime === "cloudrun") out.CLOUD_TASKS_QUEUE ??= "imports";
// Render: patrón de segundo plano elegido (D-05). El bench puede sobrescribirlo con --mode.
if (runtime === "render") out.IMPORT_MODE ??= "worker_thread";
if (runtime === "render") out.PARSE_IN_WORKER ??= "1";
// Vercel: la importación corre dentro del request (1 vCPU, hasta 300 s). El parseo sigue en un
// worker_thread porque Fluid compute comparte la instancia entre requests concurrentes.
if (runtime === "vercel") out.IMPORT_MODE ??= "inline";
if (runtime === "vercel") out.PARSE_IN_WORKER ??= "1";
if (runtime === "vercel") out.RESUME_ON_BOOT = "0";

if (format === "yaml") for (const [k, v] of Object.entries(out)) process.stdout.write(`${k}: ${JSON.stringify(String(v))}\n`);
else process.stdout.write(JSON.stringify(Object.entries(out).map(([key, value]) => ({ key, value: String(value) }))));
