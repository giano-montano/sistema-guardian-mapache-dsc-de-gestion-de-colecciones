// Carga de .env para el bench y resolución de objetivos. ENV_FILE elige el archivo (por defecto .env;
// para local, ENV_FILE=.env.local). Las variables ya definidas en la terminal tienen prioridad.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const file = path.resolve(ROOT, process.env.ENV_FILE || ".env");
if (fs.existsSync(file)) {
  const snapshot = { ...process.env };
  process.loadEnvFile(file);
  for (const [k, v] of Object.entries(snapshot)) process.env[k] = v;
}
export const ENV_FILE = fs.existsSync(file) ? path.relative(ROOT, file) : null;

export const args = process.argv.slice(2);
export function opt(name: string, def?: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) return args[i + 1];
  return def;
}
export const flag = (name: string) => args.includes(`--${name}`);
export const fromRoot = (p: string) => path.resolve(ROOT, p);

/** Objetivos conocidos. --target render|vercel|local (cloudrun ya no se usa, D-10) o una URL. */
export function targetUrl(t: string): string {
  if (/^https?:\/\//.test(t)) return t.replace(/\/$/, "");
  const key = { cloudrun: "BENCH_CLOUDRUN_URL", render: "BENCH_RENDER_URL", vercel: "BENCH_VERCEL_URL", aws: "BENCH_AWS_URL", local: "BENCH_TARGET_LOCAL" }[t];
  const v = key ? process.env[key] : undefined;
  if (!v) throw new Error(`Objetivo "${t}" sin URL (${key ?? "use una URL"}) en ${ENV_FILE ?? ".env"}`);
  return v.replace(/\/$/, "");
}

export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta ${name} en ${ENV_FILE ?? ".env"}`);
  return v;
}
