// Verifica que los objetivos estén listos para medir: origen (Lima, ASN esperado), commit desplegado,
// dataset sembrado, login y token de lab. Sale con código 1 si falta algo fatal.
//   npx tsx bench/preflight.ts --targets cloudrun,render
import { opt, targetUrl } from "./lib/env.ts";
import { preflight, printChecks } from "./lib/preflight.ts";

let fail = false;
for (const t of opt("targets", opt("target", "local"))!.split(",")) {
  const r = await preflight(t, targetUrl(t), { manifest: opt("manifest") });
  printChecks(t, r.checks);
  if (!r.ok) fail = true;
}
console.log(fail ? "\nNO LISTO: corrige lo marcado con ✗ antes de medir." : "\nLISTO para medir.");
process.exitCode = fail ? 1 : 0;
