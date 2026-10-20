// Carga api/.env si existe (desarrollo y CLI). Las variables que ya vienen del entorno tienen prioridad.
// Se importa antes que config.ts, que lee process.env al cargarse.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const archivo = new URL("../../.env", import.meta.url);
if (existsSync(archivo)) {
  for (const [clave, valor] of Object.entries(parseEnv(readFileSync(archivo, "utf8")))) process.env[clave] ??= valor;
}
