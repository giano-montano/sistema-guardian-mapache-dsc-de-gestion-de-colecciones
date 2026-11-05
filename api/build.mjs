// Empaqueta la entrada de Lambda con esbuild (D-29): dist/lambda/index.mjs, más el hilo que lee hojas de cálculo.
// Así el paquete no necesita node_modules (ni los enlaces de pnpm) y el zip queda chico.
// infra/aws-academico/empaquetar.mjs le agrega la SPA y el CA de RDS.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";

const resultado = await build({
  // leer-hoja corre en un worker_thread (compartido/hoja.ts): va como archivo aparte, al lado de index.mjs.
  entryPoints: { index: "src/lambda.ts", "leer-hoja": "src/compartido/leer-hoja.mjs" },
  outdir: "dist/lambda",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: "linked",
  metafile: true,
  // pg intenta cargar pg-native solo si se pide; no se usa.
  external: ["pg-native"],
  // Las dependencias en CommonJS usan require() y __dirname, que un bundle ESM no tiene: se los damos. pdfkit lee
  // sus fuentes con __dirname + "/data/*.afm", y por eso esa carpeta se copia al lado del bundle (abajo).
  banner: {
    js:
      "import { createRequire } from 'node:module'; import { fileURLToPath as __aRuta } from 'node:url';" +
      " const require = createRequire(import.meta.url); const __dirname = __aRuta(new URL('.', import.meta.url));",
  },
  logLevel: "warning",
});

// Las fuentes estándar del PDF (reportes, RF-48): sin ellas, cada reporte en PDF falla en la Lambda.
const fuentesPdf = path.join(path.dirname(createRequire(import.meta.url).resolve("pdfkit")), "data");
fs.cpSync(fuentesPdf, "dist/lambda/data", { recursive: true });

const bytes = Object.values(resultado.metafile.outputs).reduce((s, o) => s + o.bytes, 0);
console.log(`dist/lambda: ${(bytes / 1048576).toFixed(1)} MB, más las fuentes de pdfkit en data/`);
