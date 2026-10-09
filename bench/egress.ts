// E5b / E7 — bytes por operación y proyección mensual contra las capas gratuitas.
//
//   npx tsx bench/egress.ts --target cloudrun --n 30
//
// Por escenario mide: bytes HTTP en el cable con gzip y sin gzip (API → navegador: egress del runtime)
// y bytes leídos del socket de Postgres (BD → API: egress de Neon, que cuenta contra sus 5 GB).
// Luego proyecta un mes con el modelo de uso de bench/usage-model.json (editable y citado en RESULTS).
import * as fs from "node:fs";
import { Api } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, fromRoot, need, opt, targetUrl } from "./lib/env.ts";
import { acquireLock, loadManifest, newRunId, saveRun } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { scenarioPath, type Scenario } from "./lib/scenarios.ts";
import { summary } from "./lib/stats.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const n = Number(opt("n", "30"));
const m = loadManifest(opt("manifest"));
const model = JSON.parse(fs.readFileSync(fromRoot(opt("model", "bench/usage-model.json")!), "utf8")) as {
  users: number;
  workdaysPerMonth: number;
  perUserPerDay: Record<string, number>;
  limits: Record<string, { bytes: number; source: string }>;
};

const runId = newRunId(`E7-egress-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
saveRun(runId, { target, n, model, health: pf.health, origin: pf.origin });
const csv = new CsvWriter("e7_egress.csv", runId, pf.origin.label, `bench/egress.ts ${args.join(" ")}`);
const api = new Api(base);
await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));

const perOp: Record<string, { gzip: number; identity: number; dbRx: number }> = {};
for (const s of Object.keys(model.perUserPerDay) as Scenario[]) {
  const gz: number[] = [];
  const id: number[] = [];
  const rx: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = scenarioPath(s, m);
    const a = await api.get(p, { gzip: true });
    const b = await api.get(p, { gzip: false });
    // Cabeceras ≈ 400–600 B por respuesta; se suman aparte en la proyección.
    gz.push(a.wireBytes);
    id.push(b.wireBytes);
    if (a.server.dbrx?.desc) rx.push(Number(a.server.dbrx.desc));
    for (const [metrica, valor] of [["wire_gzip_bytes", a.wireBytes], ["wire_identity_bytes", b.wireBytes], ["db_rx_bytes", Number(a.server.dbrx?.desc ?? NaN)]] as const)
      csv.write({ experimento: "E7", objetivo: target, config: { scenario: s }, metrica, muestra: i + 1, valor, unidad: "bytes" });
  }
  perOp[s] = { gzip: summary(gz).mean, identity: summary(id).mean, dbRx: summary(rx).mean || 0 };
}

const HEADERS = 600;
let httpMonth = 0;
let dbMonth = 0;
console.log(`\nescenario         gzip(B)  sin gzip(B)  BD→API(B)  ops/mes`);
for (const [s, perDay] of Object.entries(model.perUserPerDay)) {
  const ops = perDay * model.users * model.workdaysPerMonth;
  const o = perOp[s];
  httpMonth += ops * (o.gzip + HEADERS);
  dbMonth += ops * o.dbRx;
  console.log(`${s.padEnd(16)} ${o.gzip.toFixed(0).padStart(8)} ${o.identity.toFixed(0).padStart(11)} ${o.dbRx.toFixed(0).padStart(10)} ${String(ops).padStart(8)}`);
}
const GB = 1e9;
console.log(`\nProyección mensual (${model.users} usuarios, ${model.workdaysPerMonth} días): HTTP ${(httpMonth / GB).toFixed(3)} GB · BD→API ${(dbMonth / GB).toFixed(3)} GB`);
for (const [k, l] of Object.entries(model.limits)) {
  const used = k.startsWith("db") ? dbMonth : httpMonth;
  console.log(`  ${k.padEnd(22)} límite ${(l.bytes / GB).toFixed(1)} GB → ${((100 * used) / l.bytes).toFixed(2)} %   (${l.source})`);
  csv.write({ experimento: "E7", objetivo: target, config: { limit: k, model }, metrica: "projected_pct_of_free", muestra: 1, valor: ((100 * used) / l.bytes).toFixed(3), unidad: "%" });
}
console.log(`CSV: ${csv.file}`);
