// E1.5 — EXPERIMENTO PRINCIPAL (RNF-04 + RNF-05): 10 clientes buscando MIENTRAS corre una importación.
//
//   npx tsx bench/load.ts --target cloudrun --clients 10 --duration 420 --import data/synth/import-4380.xlsx \
//       --import-at 60 --mode inline
//
// Cada cliente es un usuario de consulta distinto (sesión propia) que alterna escenarios (LOAD_MIX)
// con una pausa aleatoria (--think-ms, por defecto 0–2000 ms: 10 personas reales no disparan en
// ráfaga). Un cliente admin sube el archivo en --import-at segundos y se sondea el lote cada 2 s.
// Cada muestra se etiqueta con la fase de la importación en que ocurrió: antes, staging (parseo),
// staged, applying, después. Así se ve exactamente qué fase degrada la búsqueda.
// Al final se deshace el lote (--keep para conservarlo) y la base queda igual para la siguiente corrida.
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, fromRoot, opt, targetUrl } from "./lib/env.ts";
import { acquireLock, loadManifest, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { pickMix, scenarioPath, verdict } from "./lib/scenarios.ts";
import { fmt, summary } from "./lib/stats.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const nClients = Number(opt("clients", "10"));
const durationS = Number(opt("duration", "420"));
const importFile = opt("import");
const importAt = Number(opt("import-at", "60"));
const mode = opt("mode");
const [thinkMin, thinkMax] = (opt("think-ms", "0-2000") ?? "0-2000").split("-").map(Number);
const m = loadManifest(opt("manifest"));

const runId = newRunId(`E1-load-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const admin = new Api(base);
await admin.login(process.env.BENCH_USER_EMAIL!, process.env.BENCH_USER_PASSWORD!);
await admin.lab("POST", "/reset-peaks");
const cfg = { clients: nClients, durationS, importFile, importAt, mode: mode ?? (pf.health as { config: { importMode: string } }).config.importMode, think: [thinkMin, thinkMax] };
saveRun(runId, { target, cfg, health: pf.health, origin: pf.origin });
const csv = new CsvWriter("e1_load.csv", runId, pf.origin.label, `bench/load.ts ${args.join(" ")}`);

// --- clientes
const clients: Api[] = [];
for (let i = 1; i <= nClients; i++) {
  const c = new Api(base);
  await c.login(`bench-consulta-${String(i).padStart(2, "0")}@lab.local`, process.env.BENCH_USER_PASSWORD!);
  clients.push(c);
}
type Sample = { t: number; client: number; scenario: string; ms: number; status: number; dbMs?: number; appMs?: number; instance?: string };
const samples: Sample[] = [];
const phases: { t: number; status: string; applied: number }[] = [];
const t0 = Date.now();
const end = t0 + durationS * 1000;

async function runClient(idx: number) {
  const c = clients[idx];
  await sleep(Math.random() * 1000);
  while (Date.now() < end) {
    const s = pickMix();
    const r = await c.get(scenarioPath(s, m));
    samples.push({ t: Date.now() - t0, client: idx + 1, scenario: s, ms: r.totalMs, status: r.status, dbMs: r.server.db?.dur, appMs: r.server.app?.dur, instance: String(r.headers["x-instance-id"] ?? "") });
    await sleep(thinkMin + Math.random() * (thinkMax - thinkMin));
  }
}

let batchId: string | undefined;
let importResult: unknown;
async function runImport() {
  if (!importFile) return;
  await sleep(importAt * 1000);
  phases.push({ t: Date.now() - t0, status: "upload", applied: 0 });
  const q = `?auto_approve=1${mode ? `&mode=${mode}` : ""}`;
  // El lote nuevo es el que tenga un id distinto al último existente (no depende del reloj del servidor).
  const prev = await admin.lab("GET", "/imports/latest");
  const prevId = prev.ok ? json<{ id: string } | null>(prev)?.id : undefined;
  let lastStatus = "";
  const poll = (async () => {
    // Se sondea el último lote: con IMPORT_MODE=inline todo ocurre dentro del request de subida.
    while (Date.now() < end + 600_000) {
      const r = await admin.lab("GET", "/imports/latest");
      const j = r.ok ? json<{ id: string; status: string; applied_rows: number; created_at: string } | null>(r) : null;
      if (j && j.id !== prevId) {
        batchId = j.id;
        if (j.status !== lastStatus || j.status === "applying") phases.push({ t: Date.now() - t0, status: j.status, applied: j.applied_rows });
        lastStatus = j.status;
        if (["applied", "failed", "cancelled"].includes(j.status)) return;
      }
      await sleep(2000);
    }
  })();
  const up = await admin.upload("/imports", fromRoot(importFile), q);
  const j = up.ok ? json<{ batch: { id: string; status: string; stats: unknown } }>(up) : null;
  batchId = j?.batch.id ?? batchId;
  importResult = { status: up.status, ms: up.totalMs, body: j ?? up.body.toString().slice(0, 300) };
  phases.push({ t: Date.now() - t0, status: `upload_response_${up.status}`, applied: 0 });
  await poll;
}

console.log(`\n${nClients} clientes · ${durationS}s · importación ${importFile ?? "(ninguna)"} a los ${importAt}s · run ${runId}`);
const progress = setInterval(() => process.stdout.isTTY && process.stdout.write(`\r  t=${Math.round((Date.now() - t0) / 1000)}s muestras=${samples.length} fase=${phases.at(-1)?.status ?? "antes"}   `), 2000);
await Promise.all([...clients.map((_, i) => runClient(i)), runImport()]);
clearInterval(progress);

// --- fases → etiqueta por muestra
const phaseAt = (t: number) => {
  let p = importFile ? "antes" : "sin_importacion";
  for (const ph of phases) if (ph.t <= t) p = ph.status.startsWith("upload_response") ? p : ph.status === "upload" ? "subida+staging" : ph.status;
  return p;
};
for (const s of samples) {
  const ph = phaseAt(s.t);
  const base0 = { experimento: "E1", objetivo: target, config: { ...cfg, phase: ph, scenario: s.scenario, client: s.client }, muestra: s.t };
  csv.write({ ...base0, metrica: "total_ms", valor: s.ms.toFixed(1), unidad: "ms" });
  csv.write({ ...base0, metrica: "status", valor: s.status, unidad: "http" });
  if (s.dbMs !== undefined) csv.write({ ...base0, metrica: "server_db_ms", valor: s.dbMs, unidad: "ms" });
  if (s.appMs !== undefined) csv.write({ ...base0, metrica: "server_app_ms", valor: s.appMs, unidad: "ms" });
}
for (const ph of phases) csv.write({ experimento: "E1", objetivo: target, config: cfg, metrica: `phase:${ph.status}`, muestra: ph.t, valor: ph.applied, unidad: "rows" });

const stats = await admin.lab("GET", "/stats");
const st = stats.ok ? json<{ totals: { rssPeakMb: number } }>(stats) : null;
if (st) csv.write({ experimento: "E1", objetivo: target, config: cfg, metrica: "rss_peak_mb", muestra: 1, valor: st.totals.rssPeakMb, unidad: "MB" });
let verify: unknown = null;
if (batchId) {
  const v = await admin.lab("GET", `/imports/${batchId}/verify`);
  verify = v.ok ? json(v) : v.status;
  const b = await admin.get(`/imports/${batchId}`);
  if (b.ok) saveRun(runId, { target, cfg, health: pf.health, origin: pf.origin, batch: json(b), verify, importResult, phases });
  if (!flag("keep")) await admin.lab("POST", `/imports/${batchId}/rollback`);
}

// --- resumen por fase
// Error = red caída o 5xx. Un 404/403 por permisos es la respuesta correcta (RNF-08) y se reporta aparte.
console.log(`\n\nfase                n     p50     p95    max  5xx%   4xx%  instancias  RNF-04 (p95)`);
const byPhase = new Map<string, Sample[]>();
for (const s of samples) byPhase.set(phaseAt(s.t), [...(byPhase.get(phaseAt(s.t)) ?? []), s]);
for (const [ph, xs] of byPhase) {
  const ok = xs.filter((x) => x.status > 0 && x.status < 500).map((x) => x.ms);
  const s = summary(ok);
  const errPct = (100 * (xs.length - ok.length)) / xs.length;
  const p4xx = (100 * xs.filter((x) => x.status >= 400 && x.status < 500).length) / xs.length;
  console.log(
    `${ph.padEnd(16)} ${String(xs.length).padStart(5)} ${fmt(s.p50).padStart(7)} ${fmt(s.p95).padStart(7)} ${fmt(s.max).padStart(6)} ${fmt(errPct, 1).padStart(5)} ${fmt(p4xx, 1).padStart(6)}  ${String(new Set(xs.map((x) => x.instance)).size).padStart(5)}       ${verdict(s.p95)}`,
  );
}
console.log(`\nRSS pico del proceso: ${st?.totals.rssPeakMb ?? "?"} MB · verificación del lote: ${JSON.stringify(verify)}`);
console.log(`CSV: ${csv.file}`);
