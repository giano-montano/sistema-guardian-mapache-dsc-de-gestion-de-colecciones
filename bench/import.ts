// E1.4 / E2 / RF-28 — duración de la importación por fases, en .xlsx y .xls, con el pico de RSS.
//
//   npx tsx bench/import.ts --target render --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 3
//
// Cada repetición se deshace al terminar (/lab/imports/:id/rollback) para que todas midan lo mismo
// sobre la base de 20 000 piezas. Las fases salen del propio servidor (import_batch.stats).
import * as path from "node:path";
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, fromRoot, need, opt, targetUrl } from "./lib/env.ts";
import { acquireLock, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const files = opt("files", "data/synth/import-4380.xlsx,data/synth/import-4380.xls")!.split(",").map(fromRoot);
const repeat = Number(opt("repeat", "3"));
const mode = opt("mode", "inline")!;

const runId = newRunId(`E1-import-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const csv = new CsvWriter("e1_import.csv", runId, pf.origin.label, `bench/import.ts ${args.join(" ")}`);
const admin = new Api(base);
await admin.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
const results: unknown[] = [];

for (const file of files) {
  for (let r = 1; r <= repeat; r++) {
    await admin.lab("POST", "/reset-peaks");
    const up = await admin.upload("/imports", file, `?auto_approve=1&mode=${mode}`);
    if (!up.ok) {
      console.log(`✗ ${path.basename(file)} #${r}: HTTP ${up.status} ${up.body.toString().slice(0, 200)}`);
      continue;
    }
    let b = json<{ batch: { id: string; status: string } }>(up).batch as { id: string; status: string; stats: Record<string, number>; counts: unknown };
    while (b.status !== "applied" && b.status !== "failed") {
      await sleep(2000);
      b = json(await admin.get(`/imports/${b.id}`));
    }
    const stats = json<{ totals: { rssPeakMb: number } }>(await admin.lab("GET", "/stats"));
    const cfg = { file: path.basename(file), format: path.extname(file).slice(1), mode, rows: (b.stats as Record<string, number>).stage_rows };
    const w = (metrica: string, valor: number | string | undefined, unidad: string) =>
      valor !== undefined && csv.write({ experimento: "E1", objetivo: target, config: cfg, metrica, muestra: r, valor, unidad });
    w("request_total_ms", up.totalMs.toFixed(0), "ms");
    for (const k of ["receive_ms", "load_file_ms", "parse_ms", "map_normalize_ms", "copy_ms", "classify_ms", "apply_ms_last_run", "stage_cpu_ms", "apply_cpu_ms_last_run"])
      w(k, b.stats[k], "ms");
    for (const k of ["stage_rss_peak_mb", "stage_rss_delta_mb", "apply_rss_peak_mb"]) w(k, b.stats[k], "MB");
    w("process_rss_peak_mb", stats.totals.rssPeakMb, "MB");
    w("upload_bytes", b.stats.upload_bytes, "bytes");
    console.log(
      `${path.basename(file).padEnd(18)} #${r}  total=${(up.totalMs / 1000).toFixed(1)}s parse=${b.stats.parse_ms}ms copy=${b.stats.copy_ms}ms classify=${b.stats.classify_ms}ms apply=${b.stats.apply_ms_last_run}ms rss_pico=${stats.totals.rssPeakMb}MB`,
    );
    results.push({ file: cfg.file, r, stats: b.stats, counts: b.counts });
    if (!flag("keep")) await admin.lab("POST", `/imports/${b.id}/rollback`);
  }
}
saveRun(runId, { target, mode, health: pf.health, origin: pf.origin, results });
console.log(`CSV: ${csv.file}`);
