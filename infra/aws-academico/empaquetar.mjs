// Arma la carpeta que Terraform comprime y sube a la Lambda (A-01):
//   .build/lambda/index.mjs   la API en un solo archivo (api/build.mjs)
//   .build/lambda/web/        la SPA compilada (web/dist), que la Lambda sirve en el mismo origen
//   .build/lambda/rds-ca.pem  el CA de RDS, para verificar el certificado de la BD (A-02)
// Antes hay que correr `pnpm build`.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const salida = path.join(raiz, ".build/lambda");
for (const requerido of ["api/dist/lambda/index.mjs", "web/dist/index.html"])
  if (!fs.existsSync(path.join(raiz, requerido))) throw new Error(`Falta ${requerido}: corre "pnpm build" antes`);

fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });
fs.cpSync(path.join(raiz, "api/dist/lambda"), salida, { recursive: true });
fs.cpSync(path.join(raiz, "web/dist"), path.join(salida, "web"), { recursive: true });

// https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html. Se baja una vez y se reusa.
const ca = path.join(raiz, ".build/rds-ca.pem");
if (!fs.existsSync(ca)) {
  const res = await fetch("https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem");
  if (!res.ok) throw new Error(`CA de RDS: HTTP ${res.status}`);
  fs.writeFileSync(ca, await res.text());
}
fs.copyFileSync(ca, path.join(salida, "rds-ca.pem"));

let bytes = 0;
const medir = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) medir(path.join(dir, e.name));
    else bytes += fs.statSync(path.join(dir, e.name)).size;
  }
};
medir(salida);
console.log(`.build/lambda: ${(bytes / 1048576).toFixed(1)} MB sin comprimir (límite de Lambda: 250 MB)`);
