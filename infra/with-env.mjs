// Ejecuta un comando con las variables de un archivo .env en su entorno, sin imprimirlas y sin que el
// shell las interprete (las URL de Neon traen `&`, que con `source` cortaba la línea).
//   node infra/with-env.mjs <archivo .env> <comando> [args...]
// Usa util.parseEnv, el mismo parser que process.loadEnvFile (bench/lib/env.ts). Las variables ya
// definidas en la terminal tienen prioridad. infra/lib.sh lo usa para relanzar cada script.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { parseEnv } from "node:util";

const [file, cmd, ...args] = process.argv.slice(2);
if (!file || !cmd) {
  console.error("uso: node infra/with-env.mjs <archivo .env> <comando> [args...]");
  process.exit(2);
}
const env = { ...parseEnv(fs.readFileSync(file, "utf8")), ...process.env, LAB_ENV_LOADED: "1" };
const r = spawnSync(cmd, args, { env, stdio: "inherit" });
if (r.error) {
  console.error(`no se pudo ejecutar ${cmd}: ${r.error.message}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
