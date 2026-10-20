// AWS académica (D-19): arma el paquete de la Lambda con la MISMA app que corre en Vercel y en Render.
//   node infra/aws-academico/build.mjs          → .aws-academico/lambda/ (Terraform lo comprime)
// Igual que infra/vercel/build-output.mjs: dependencias de producción del workspace api con el lockfile,
// más api/dist compilado con tsc. Se agregan:
//   - web/: una SPA de muestra (index.html y un bundle de ~300 KB con hash), para probar que la Lambda
//     sirve los estáticos en el mismo origen (no hay CloudFront en el Learner Lab);
//   - rds-ca.pem: el bundle de CA de RDS, para conectar con sslmode=verify-full.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, ".aws-academico/lambda");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

execFileSync(npm, ["run", "build", "-w", "api"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ["package.json", "package-lock.json", "api/package.json", "bench/package.json", "tools/package.json", "worker/package.json"]) {
  fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
  fs.copyFileSync(path.join(root, f), path.join(out, f));
}
// Lambda corre en arm64 (Linux): ninguna dependencia de la API es nativa, así que el npm ci de Windows sirve.
execFileSync(npm, ["ci", "-w", "api", "--include-workspace-root=false", "--omit=dev", "--no-audit", "--no-fund", "--ignore-scripts"], {
  cwd: out,
  stdio: "inherit",
  shell: process.platform === "win32",
});
fs.rmSync(path.join(out, "node_modules/@lab"), { recursive: true, force: true });
for (const f of ["bench", "tools", "worker"]) fs.rmSync(path.join(out, f), { recursive: true, force: true });
fs.cpSync(path.join(root, "api/dist"), path.join(out, "api/dist"), { recursive: true });

// SPA de muestra: el tamaño típico de un bundle de React con Vite, con nombre por hash como lo deja Vite.
// Contenido fijo (no aleatorio): así el zip no cambia entre builds y Terraform no redespliega sin motivo.
let relleno = "";
for (let i = 0; relleno.length < 300_000; i++) relleno += createHash("sha256").update(String(i)).digest("base64");
const bundle = `// bundle de muestra\n/* ${relleno} */\nconsole.log("spa");\n`;
const hash = createHash("sha256").update(bundle).digest("hex").slice(0, 8);
fs.mkdirSync(path.join(out, "web/assets"), { recursive: true });
fs.writeFileSync(path.join(out, `web/assets/index-${hash}.js`), bundle);
fs.writeFileSync(
  path.join(out, "web/index.html"),
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Colecciones MATP</title><script type="module" src="/assets/index-${hash}.js"></script></head><body><div id="root"></div></body></html>\n`,
);

// CA de RDS (https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)
const ca = path.join(root, ".aws-academico/rds-ca.pem");
if (!fs.existsSync(ca)) {
  const res = await fetch("https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem");
  if (!res.ok) throw new Error(`CA de RDS: HTTP ${res.status}`);
  fs.writeFileSync(ca, await res.text());
}
fs.copyFileSync(ca, path.join(out, "rds-ca.pem"));

let bytes = 0;
let files = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile()) (bytes += fs.statSync(p).size), files++;
    if (e.name.endsWith(".node")) console.warn(`binario nativo: ${path.relative(out, p)} (no sirve en Lambda arm64)`);
  }
};
walk(out);
console.log(JSON.stringify({ output: path.relative(root, out), files, mb: +(bytes / 1048576).toFixed(1), limitUnzippedMb: 250, spaBundle: `index-${hash}.js` }));
