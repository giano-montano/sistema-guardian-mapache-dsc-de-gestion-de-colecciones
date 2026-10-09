// D-11 — Arma .vercel/output (Build Output API v3) con la MISMA app que corre en Render.
//   node infra/vercel/build-output.mjs        (lo llama infra/vercel/deploy.sh)
// Igual que el Dockerfile: dependencias de producción del workspace api con el lockfile del repo y
// api/dist compilado con tsc. Se despliega con `vercel deploy --prebuilt`, sin detección de framework:
// el workspace se llama api/ y Vercel trataría esa carpeta como funciones sueltas.
// Referencia: https://vercel.com/docs/build-output-api/v3 (consultada el 2026-10-08).
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, ".vercel/output");
const func = path.join(out, "functions/index.func");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(func, { recursive: true });
for (const f of ["package.json", "package-lock.json", "api/package.json", "bench/package.json", "tools/package.json", "worker/package.json"]) {
  fs.mkdirSync(path.dirname(path.join(func, f)), { recursive: true });
  fs.copyFileSync(path.join(root, f), path.join(func, f));
}
execFileSync(npm, ["ci", "-w", "api", "--include-workspace-root=false", "--omit=dev", "--no-audit", "--no-fund", "--ignore-scripts"], {
  cwd: func,
  stdio: "inherit",
  shell: process.platform === "win32",
});
// Los enlaces de los workspaces (@lab/*) no hacen falta en runtime y los symlinks no se suben bien.
fs.rmSync(path.join(func, "node_modules/@lab"), { recursive: true, force: true });
for (const f of ["bench", "tools", "worker"]) fs.rmSync(path.join(func, f), { recursive: true, force: true });
fs.cpSync(path.join(root, "api/dist"), path.join(func, "api/dist"), { recursive: true });

fs.writeFileSync(
  path.join(func, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "api/dist/vercel.js",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      // Hobby: 300 s es el máximo y el valor por defecto con Fluid compute (https://vercel.com/docs/functions/limitations).
      maxDuration: 300,
      regions: ["iad1"],
    },
    null,
    2,
  ),
);
fs.writeFileSync(path.join(out, "config.json"), JSON.stringify({ version: 3, routes: [{ src: "/(.*)", dest: "/index" }] }, null, 2));

let bytes = 0;
let files = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile()) (bytes += fs.statSync(p).size), files++;
    if (e.name.endsWith(".node")) console.warn(`binario nativo: ${path.relative(func, p)} (compilado para ${process.platform})`);
  }
};
walk(func);
console.log(JSON.stringify({ output: path.relative(root, out), files, mb: +(bytes / 1048576).toFixed(1), limitMb: 250 }));
