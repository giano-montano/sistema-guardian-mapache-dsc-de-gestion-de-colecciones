// E1.7 — RNF-19: matar la instancia A MITAD de un bloque y verificar que no quedan datos a medias
// y que el lote se reanuda solo (o con un empujón explícito, que también se registra).
//
//   npx tsx bench/resilience.ts --target render --mode worker_thread --crash-after 2
//   npx tsx bench/resilience.ts --target cloudrun --mode cloud_tasks --crash-after 2
//
// Requiere LAB_ALLOW_CRASH=1 en el objetivo. El proceso se mata con SIGKILL dentro de la transacción
// del bloque N+1 (después de insertar, antes del COMMIT). Se mide:
//   - invariantes justo después del corte (ningún bloque a medias),
//   - tiempo hasta que vuelve a responder /health (reinicio de la plataforma),
//   - tiempo hasta que el lote queda 'applied' y las invariantes finales.
// Reanudación según el modo: inline/after_response/worker_thread → al arrancar (RESUME_ON_BOOT, tras
// vencer el lease) o al consultar el lote (GET /imports/:id con el lease vencido: es el camino de Vercel,
// que no tiene "arranque"); cloud_tasks/cloud_run_job → reintento de la tarea (sin uso desde D-10).
// --nudge-after S fuerza POST /internal/imports/:id/run si en S segundos no se reanudó.
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, fromRoot, need, opt, targetUrl } from "./lib/env.ts";
import { request } from "./lib/http.ts";
import { acquireLock, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const mode = opt("mode", "inline")!;
const crashAfter = Number(opt("crash-after", "2"));
const file = fromRoot(opt("file", "data/synth/import-4380.xlsx")!);
const nudgeAfter = Number(opt("nudge-after", "240"));
const timeoutS = Number(opt("timeout", "1200"));

const runId = newRunId(`E1-resilience-${target}-${mode}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const csv = new CsvWriter("e1_resilience.csv", runId, pf.origin.label, `bench/resilience.ts ${args.join(" ")}`);
const admin = new Api(base);
await admin.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
const h0 = pf.health as { instance: { id: string } };
const cfg = { mode, crashAfter, file: file.split(/[\\/]/).pop() };
const w = (metrica: string, valor: number | string, unidad: string) => csv.write({ experimento: "E1", objetivo: target, config: cfg, metrica, muestra: 1, valor, unidad });

const prev = await admin.lab("GET", "/imports/latest");
const prevId = prev.ok ? json<{ id: string } | null>(prev)?.id : undefined;
console.log(`→ subiendo con crash_after_chunk=${crashAfter} (modo ${mode})`);
const t0 = Date.now();
const up = await admin.upload("/imports", file, `?auto_approve=1&mode=${mode}&crash_after_chunk=${crashAfter}`);
console.log(`  respuesta del upload: HTTP ${up.status} ${up.error ?? ""} en ${(up.totalMs / 1000).toFixed(1)} s`);
w("upload_status", up.status, "http");

// 1) Esperar a que la instancia muera y vuelva (otra instancia o la misma reiniciada).
let batchId: string | undefined;
let newInstance = "";
let tBack = NaN;
for (let i = 0; Date.now() - t0 < timeoutS * 1000; i++) {
  const h = await request(`${base}/health`, { agent: "fresh", timeoutMs: 15_000 });
  if (h.ok) {
    const id = json<{ instance: { id: string } }>(h).instance.id;
    if (id !== h0.instance.id || mode === "cloud_tasks" || mode === "cloud_run_job") {
      newInstance = id;
      tBack = Date.now() - t0;
      break;
    }
  }
  await sleep(2000);
}
console.log(`  instancia nueva ${newInstance || "(no detectada)"} a los ${(tBack / 1000).toFixed(1)} s`);
w("instance_back_s", (tBack / 1000).toFixed(1), "s");
w("instance_changed", newInstance && newInstance !== h0.instance.id ? 1 : 0, "bool");

// 2) Invariantes justo después del corte.
await admin.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD")).catch(() => {});
const latest = await admin.lab("GET", "/imports/latest");
const lb = latest.ok ? json<{ id: string; status: string } | null>(latest) : null;
if (lb && lb.id !== prevId) batchId = lb.id;
if (!batchId) throw new Error("no se encontró el lote nuevo");
const v1 = json<Record<string, unknown>>(await admin.lab("GET", `/imports/${batchId}/verify`));
console.log("  tras el corte:", JSON.stringify(v1));
w("after_crash_chunks_done", Number(v1.chunks_done), "chunks");
w("after_crash_pieces_in_pending_chunks", Number(v1.pieces_in_pending_chunks), "rows");
w("after_crash_invariants_ok", v1.ok ? 1 : 0, "bool");

// 3) Reanudación.
let nudged = false;
let resumedOnRead = false;
let final: Record<string, unknown> = {};
for (;;) {
  const b = json<{ status: string; applied_rows: number; chunks_done: number; chunks_total: number; resumed_on_read?: unknown }>(
    await admin.get(`/imports/${batchId}`, { timeoutMs: 600_000 }),
  );
  if (b.resumed_on_read) resumedOnRead = true;
  process.stdout.write(`\r  ${b.status} ${b.chunks_done}/${b.chunks_total} bloques · t=${Math.round((Date.now() - t0) / 1000)} s   `);
  if (b.status === "applied") break;
  if (!nudged && Date.now() - t0 > nudgeAfter * 1000) {
    nudged = true;
    console.log("\n  empujón: POST /internal/imports/:id/run");
    await request(`${base}/internal/imports/${batchId}/run`, { method: "POST", headers: { "x-internal-token": need("INTERNAL_TASK_TOKEN") }, timeoutMs: 1_800_000 });
  }
  if (Date.now() - t0 > timeoutS * 1000) break;
  await sleep(3000);
}
const tDone = Date.now() - t0;
final = json<Record<string, unknown>>(await admin.lab("GET", `/imports/${batchId}/verify`));
console.log(`\n  final (${(tDone / 1000).toFixed(1)} s, empujón=${nudged}, retomado al consultar=${resumedOnRead}):`, JSON.stringify(final));
w("recovered_s", (tDone / 1000).toFixed(1), "s");
w("needed_nudge", nudged ? 1 : 0, "bool");
w("resumed_on_read", resumedOnRead ? 1 : 0, "bool");
w("final_status_applied", final.status === "applied" ? 1 : 0, "bool");
w("final_invariants_ok", final.ok ? 1 : 0, "bool");
saveRun(runId, { target, cfg, health: pf.health, origin: pf.origin, batchId, afterCrash: v1, final, nudged, tBack, tDone });
if (!flag("keep")) await admin.lab("POST", `/imports/${batchId}/rollback`);
console.log(final.ok && final.status === "applied" ? "RNF-19: PASA" : "RNF-19: NO PASA");
