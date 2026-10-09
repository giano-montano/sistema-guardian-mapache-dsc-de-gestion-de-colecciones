// E1.2 / E2 — arranque en frío PROVOCADO, en minutos y no en horas (reemplaza la tarde de cold.ts,
// que el arquitecto no puede dejar corriendo; decisión del lab del 2026-10-08).
//
//   npx tsx bench/cold-forced.ts --targets vercel,render --count 5 [--runtime-cold]
//
// En cada muestra y por objetivo:
//   1. Se inicia sesión con Neon despierto (el login no es parte de lo medido).
//   2. Se apaga el cómputo de Neon por su API (POST .../endpoints/:id/suspend) y se espera "idle".
//      Es lo mismo que pasa solo a los 5 min sin consultas: el próximo connect lo despierta.
//   3. Con --runtime-cold, además, instancia nueva del runtime:
//        vercel → nuevo despliegue de producción con la misma salida prebuilt (instancias nuevas);
//        render → POST /services/:id/restart. Mide el arranque del contenedor, NO el spin-up tras
//                 15 min dormido (≈ 1 min según https://render.com/docs/free): ese se cita, no se mide.
//   4. GET /health (no toca la BD) y GET /pieces/by-code con conexión nueva: total, dbconn y si la
//      instancia es nueva (X-Instance-Seq / id). Es el "primer request del día" de un usuario.
import { execFileSync } from "node:child_process";
import { Api } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { ROOT, args, flag, need, opt, targetUrl } from "./lib/env.ts";
import { request, json } from "./lib/http.ts";
import { acquireLock, loadManifest, newRunId, origin, saveRun, sleep } from "./lib/meta.ts";
import { THRESHOLD_MS } from "./lib/scenarios.ts";

const targets = opt("targets", "vercel")!.split(",");
const count = Number(opt("count", "5"));
const runtimeCold = flag("runtime-cold");
const m = loadManifest(opt("manifest"));

const runId = newRunId(`E1-coldforced${runtimeCold ? "-runtime" : ""}`);
acquireLock(runId);
const o = await origin();
const csv = new CsvWriter("e1_cold.csv", runId, o.label, `bench/cold-forced.ts ${args.join(" ")}`);

const NEON = `https://console.neon.tech/api/v2/projects/${need("NEON_PROJECT_ID")}`;
const neonH = { authorization: `Bearer ${need("NEON_API_KEY")}`, accept: "application/json" };
async function neonEndpoint() {
  const r = await request(`${NEON}/endpoints`, { headers: neonH });
  if (!r.ok) throw new Error(`Neon API ${r.status}`);
  return json<{ endpoints: { id: string; type: string; current_state: string }[] }>(r).endpoints.find((e) => e.type === "read_write")!;
}
async function suspendNeon(): Promise<number> {
  const t0 = Date.now();
  const ep = await neonEndpoint();
  if (ep.current_state !== "idle") {
    const r = await request(`${NEON}/endpoints/${ep.id}/suspend`, { method: "POST", headers: neonH });
    if (!r.ok) throw new Error(`Neon suspend ${r.status}: ${r.body.toString().slice(0, 200)}`);
  }
  for (let i = 0; i < 60; i++) {
    if ((await neonEndpoint()).current_state === "idle") return Date.now() - t0;
    await sleep(2000);
  }
  throw new Error("Neon no llegó a idle en 2 min");
}

async function freshInstance(t: string, base: string, before: string): Promise<number> {
  const t0 = Date.now();
  if (t === "vercel") {
    const npx = process.platform === "win32" ? "npx.cmd" : "npx";
    execFileSync(npx, ["--yes", "vercel@63.1.0", "deploy", "--prebuilt", "--prod", "--yes", "--token", need("VERCEL_TOKEN")], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "inherit"],
      shell: process.platform === "win32",
    });
  } else if (t === "render") {
    const H = { authorization: `Bearer ${need("RENDER_API_KEY")}`, accept: "application/json" };
    const r = await request(`https://api.render.com/v1/services/${need("RENDER_SERVICE_ID")}/restart`, { method: "POST", headers: H });
    if (!r.ok) throw new Error(`Render restart ${r.status}`);
    // El restart es sin corte: la instancia vieja responde hasta que la nueva pasa el health check.
    for (let i = 0; ; i++) {
      if (i >= 90) throw new Error("Render: la instancia no cambió en 3 min");
      await sleep(2000);
      const h = await request(`${base}/health`, { agent: "fresh" }).catch(() => null);
      if (h?.ok && json<{ instance: { id: string } }>(h).instance.id !== before) break;
    }
  } else throw new Error(`--runtime-cold no sabe reiniciar "${t}"`);
  return Date.now() - t0;
}

const rows: Record<string, unknown>[] = [];
for (let i = 1; i <= count; i++) {
  for (const t of [...targets].sort(() => Math.random() - 0.5)) {
    const base = targetUrl(t);
    const api = new Api(base);
    await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
    const before = json<{ instance: { id: string } }>(await request(`${base}/health`)).instance.id;
    const restartMs = runtimeCold ? await freshInstance(t, base, before) : 0;
    const suspendMs = await suspendNeon();
    const cfg = { forced: runtimeCold ? "runtime+neon" : "neon", neonBefore: "idle" };
    const w = (metrica: string, valor: number | string, unidad: string) => csv.write({ experimento: "E1", objetivo: t, config: cfg, metrica, muestra: i, valor, unidad });

    const tReq = Date.now();
    const h = await request(`${base}/health`, { agent: "fresh", timeoutMs: 180_000 });
    const hb = h.ok ? json<{ instance: { id: string; seq: number } }>(h).instance : null;
    const newInstance = Boolean(hb && (hb.seq === 1 || hb.id !== before));
    const code = m.codesExisting[(i * 7) % m.codesExisting.length];
    const r = await api.get(`/pieces/by-code/${encodeURIComponent(code)}`, { agent: "fresh", timeoutMs: 180_000 });
    const firstMs = Date.now() - tReq;

    w("health_ttfb_ms", h.ttfbMs.toFixed(0), "ms");
    w("runtime_cold", newInstance ? 1 : 0, "bool");
    w("bycode_total_ms", r.totalMs.toFixed(0), "ms");
    w("bycode_status", r.status, "http");
    w("bycode_server_dbconn_ms", r.server.dbconn?.dur ?? -1, "ms");
    w("bycode_server_app_ms", r.server.app?.dur ?? -1, "ms");
    w("first_session_ms", firstMs, "ms");
    if (runtimeCold) w("restart_or_deploy_ms", restartMs, "ms");
    w("neon_suspend_ms", suspendMs, "ms");
    rows.push({ t, i, newInstance, health: h.ttfbMs, bycode: r.totalMs, dbconn: r.server.dbconn?.dur, status: r.status });
    console.log(
      `#${i} ${t.padEnd(7)} instancia nueva=${newInstance ? "sí" : "no"} health=${h.ttfbMs.toFixed(0)}ms by-code=${r.totalMs.toFixed(0)}ms` +
        ` (dbconn=${r.server.dbconn?.dur?.toFixed(0) ?? "?"}ms) HTTP ${r.status}  ${r.totalMs < THRESHOLD_MS ? "✓" : "✗"} <5s`,
    );
  }
}
saveRun(runId, { targets, count, runtimeCold, origin: o, rows });
console.log(`CSV: ${csv.file}`);
