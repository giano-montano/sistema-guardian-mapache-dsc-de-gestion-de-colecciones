// Carga variables desde un archivo .env solo en desarrollo y en las CLI. En Cloud Run y Render no
// hay archivo: las variables vienen del proveedor. Las variables ya definidas tienen prioridad.
// ENV_FILE elige el archivo (p. ej. ENV_FILE=.env para apuntar a la nube); por defecto .env.local.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const file = path.resolve(root, process.env.ENV_FILE || ".env.local");
if (fs.existsSync(file)) {
  const before = new Set(Object.keys(process.env));
  const snapshot = { ...process.env };
  process.loadEnvFile(file);
  // loadEnvFile sobrescribe: se restauran las que ya venían del entorno.
  for (const k of before) process.env[k] = snapshot[k];
}
export const envFile = fs.existsSync(file) ? path.relative(root, file) : null;
