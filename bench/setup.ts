// Siembra un objetivo con el dataset sintético y los usuarios del bench. Idempotente salvo --reset.
//
//   ENV_FILE=.env.local npx tsx bench/setup.ts --target local --file data/synth/matp-20000.xlsx
//   npx tsx bench/setup.ts --target cloudrun --file data/synth/matp-20000.xlsx --reset
//
// Usuarios: BENCH_USER_EMAIL (admin) y 10 de consulta (bench-consulta-NN@lab.local, con permiso
// sobre 6 de las 8 colecciones, para que el filtro de autorización trabaje de verdad).
import * as path from "node:path";
import { Api, json } from "./lib/client.ts";
import { flag, fromRoot, need, opt, targetUrl } from "./lib/env.ts";
import { loadManifest } from "./lib/meta.ts";
import type { Timing } from "./lib/http.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const file = fromRoot(opt("file", "data/synth/matp-20000.xlsx")!);
const manifestPath = opt("manifest") ?? file.replace(/\.(xlsx|xls)$/, ".manifest.json");
const m = loadManifest(manifestPath);
const api = new Api(base);
const step = (s: string) => console.log(`→ ${s}`);
const must = <T>(t: Timing, what: string): T => {
  if (!t.ok) throw new Error(`${what}: HTTP ${t.status} ${t.body.toString().slice(0, 300)}`);
  return json<T>(t);
};

if (flag("reset")) {
  step("reset del catálogo");
  must(await api.lab("POST", "/reset"), "reset");
}
step(`tesauro (${m.thesaurus.length} términos)`);
console.log("  ", must(await api.lab("POST", "/thesaurus", m.thesaurus), "tesauro"));

const email = need("BENCH_USER_EMAIL");
const password = need("BENCH_USER_PASSWORD");
step(`admin ${email}`);
must(await api.lab("POST", "/users", { email, password, role: "admin", name: "Bench admin" }), "admin");
await api.login(email, password);

const info0 = must<{ counts: { active: number } }>(await api.lab("GET", "/info"), "info");
if (info0.counts.active >= m.rows && !flag("force-import")) step(`ya hay ${info0.counts.active} piezas: no se importa (usa --force-import)`);
else {
  step(`importando ${path.basename(file)} (modo inline, puede tardar)`);
  const t = await api.upload("/imports", file, "?auto_approve=1&mode=inline");
  const r = must<{ batch: { status: string; counts: unknown; stats: unknown } }>(t, "importación");
  console.log("  ", r.batch.status, JSON.stringify(r.batch.counts), `${(t.totalMs / 1000).toFixed(1)} s`);
}

step("usuarios de consulta y catalogador");
const allowed = m.collections.slice(0, 6);
for (let i = 1; i <= 10; i++)
  must(
    await api.lab("POST", "/users", { email: `bench-consulta-${String(i).padStart(2, "0")}@lab.local`, password, role: "consulta", collections: allowed }),
    "consulta",
  );
must(await api.lab("POST", "/users", { email: "bench-catalogador@lab.local", password, role: "catalogador", collections: "all" }), "catalogador");

must(await api.lab("PUT", "/meta/dataset", { datasetId: m.datasetId, rows: m.rows, file: path.basename(file), seededAt: new Date().toISOString() }), "meta");
const info = must<{ counts: unknown; db: unknown }>(await api.lab("GET", "/info"), "info");
console.log(JSON.stringify({ counts: info.counts, db: info.db }, null, 2));
