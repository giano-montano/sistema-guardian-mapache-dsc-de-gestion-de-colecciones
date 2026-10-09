// Completa .env sin tocar lo que ya tiene valor y sin imprimir ningún valor.
//   npx tsx tools/src/env-init.ts            (o ENV_FILE=.env.otro)
// 1. Agrega al final las claves de .env.example que falten, con su valor por defecto del ejemplo.
// 2. Genera los secretos internos del lab ([auto]) que estén vacíos. Nunca toca las claves de proveedores.
import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const file = path.resolve(root, process.env.ENV_FILE || ".env");
const example = fs.readFileSync(path.join(root, ".env.example"), "utf8").split(/\r?\n/);
const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
const AUTO = ["BETTER_AUTH_SECRET", "MEDIA_TOKEN_SECRET", "INTERNAL_TASK_TOKEN", "LAB_ADMIN_TOKEN", "BENCH_USER_PASSWORD"];
const re = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/;
const valueOf = (raw: string) => raw.replace(/(^|\s+)#.*$/, "").trim();

const present = new Map<string, number>();
lines.forEach((l, i) => {
  const m = l.match(re);
  if (m && !l.trim().startsWith("#")) present.set(m[1], i);
});
const generated: string[] = [];
for (const k of AUTO) {
  const i = present.get(k);
  if (i !== undefined && valueOf(lines[i].match(re)![2]) === "") {
    lines[i] = `${k}=${randomBytes(32).toString("base64url")}`;
    generated.push(k);
  }
}
// Claves presentes pero vacías que en el ejemplo tienen un valor por defecto no secreto (p. ej. GCP_REGION).
const defaults: string[] = [];
for (const l of example) {
  const m = l.match(re);
  if (!m || l.trim().startsWith("#")) continue;
  const def = valueOf(m[2]);
  const i = present.get(m[1]);
  if (def && i !== undefined && valueOf(lines[i].match(re)![2]) === "") {
    lines[i] = `${m[1]}=${def}`;
    defaults.push(m[1]);
  }
}
const added: string[] = [];
const tail: string[] = [];
for (const l of example) {
  const m = l.match(re);
  if (!m || l.trim().startsWith("#") || present.has(m[1])) continue;
  const def = valueOf(m[2]);
  tail.push(`${m[1]}=${AUTO.includes(m[1]) ? randomBytes(32).toString("base64url") : def}`);
  added.push(m[1]);
  if (AUTO.includes(m[1])) generated.push(m[1]);
}
if (tail.length) lines.push("", `# --- agregado por tools/src/env-init.ts el ${new Date().toISOString().slice(0, 10)} ---`, ...tail);
fs.writeFileSync(file, lines.join("\n").replace(/\n*$/, "\n"));
console.log(`${path.basename(file)}: ${added.length} claves agregadas, ${defaults.length} valores por defecto (${defaults.join(", ") || "ninguno"}), ${generated.length} secretos generados (${generated.join(", ") || "ninguno"}). No se imprimió ningún valor.`);
