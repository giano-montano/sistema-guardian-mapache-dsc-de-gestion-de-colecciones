// E8 — exportación con 20 000 piezas (RF-45, RF-48, RF-49): duración, bytes y pico de RSS.
//
//   npx tsx bench/export.ts --target render --repeat 3
//
// Si el proceso se queda sin memoria (512 MB en Render Free), la plataforma lo reinicia: se detecta
// porque cambia X-Instance-Id en /health. Ese es justamente el dato que decide si la exportación
// completa puede ir en línea o debe ser un trabajo en segundo plano / streaming.
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, need, opt, targetUrl } from "./lib/env.ts";
import { request } from "./lib/http.ts";
import { acquireLock, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const repeat = Number(opt("repeat", "3"));
const formats = opt("formats", "csv,xlsx,pdf")!.split(",");

const runId = newRunId(`E8-export-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
saveRun(runId, { target, repeat, formats, health: pf.health, origin: pf.origin });
const csv = new CsvWriter("e8_export.csv", runId, pf.origin.label, `bench/export.ts ${args.join(" ")}`);
const api = new Api(base);
await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));

const instanceId = async () => {
  const h = await request(`${base}/health`, { agent: "fresh" });
  return h.ok ? json<{ instance: { id: string } }>(h).instance.id : "down";
};

for (const f of formats) {
  const path = f === "pdf" ? "/export/report.pdf" : `/export/pieces.${f}`;
  for (let r = 1; r <= repeat; r++) {
    await api.lab("POST", "/reset-peaks");
    const before = await instanceId();
    const t = await api.get(path, { timeoutMs: 600_000 });
    await sleep(1000);
    const after = await instanceId();
    const st = await api.lab("GET", "/stats");
    const peak = st.ok ? json<{ totals: { rssPeakMb: number } }>(st).totals.rssPeakMb : NaN;
    const cfg = { format: f };
    const w = (metrica: string, valor: number | string, unidad: string) => csv.write({ experimento: "E8", objetivo: target, config: cfg, metrica, muestra: r, valor, unidad });
    w("total_ms", t.totalMs.toFixed(0), "ms");
    w("ttfb_ms", t.ttfbMs.toFixed(0), "ms");
    w("status", t.status, "http");
    w("body_bytes", t.bodyBytes, "bytes");
    w("wire_bytes", t.wireBytes, "bytes");
    w("process_rss_peak_mb", peak, "MB");
    w("instance_restarted", before !== after ? 1 : 0, "bool");
    if (t.headers["x-export-rss-peak-mb"]) w("export_rss_peak_mb", String(t.headers["x-export-rss-peak-mb"]), "MB");
    console.log(
      `${f.padEnd(5)} #${r} HTTP ${t.status} ${(t.totalMs / 1000).toFixed(1)}s ${(t.bodyBytes / 1024 / 1024).toFixed(1)}MB rss_pico=${peak}MB ${before !== after ? "⚠ INSTANCIA REINICIADA" : ""}`,
    );
  }
}
console.log(`CSV: ${csv.file}`);
