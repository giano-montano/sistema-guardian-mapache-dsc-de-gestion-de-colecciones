// E1.2 / E2 — arranque en frío real: un request cada --interval minutos durante horas.
//
//   npx tsx bench/cold.ts --targets cloudrun,render --interval 20 --count 30
//
// Déjalo corriendo en una terminal (ver HUMAN_STEPS: evitar que Windows suspenda la máquina).
// En cada tick, en orden aleatorio por objetivo:
//   1. Estado de la BD ANTES de tocarla (Neon API: endpoint idle/active), si hay NEON_API_KEY.
//   2. GET /health con conexión nueva → TTFB. Frío del runtime = instancia nueva (seq=1 o id distinto).
//   3. GET /pieces/by-code con conexión nueva → total y el segmento dbconn del servidor (frío de la BD).
// No hace falta adivinar por la latencia: el servidor declara si es una instancia nueva.
import { Api } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, opt, targetUrl } from "./lib/env.ts";
import { request, json } from "./lib/http.ts";
import { acquireLock, loadManifest, newRunId, origin, saveRun, sleep } from "./lib/meta.ts";

const targets = opt("targets", "cloudrun,render")!.split(",");
const intervalMin = Number(opt("interval", "20"));
const count = Number(opt("count", "30"));
const m = loadManifest(opt("manifest"));

const runId = newRunId("E1-cold");
acquireLock(runId);
const o = await origin();
saveRun(runId, { targets, intervalMin, count, origin: o });
const csv = new CsvWriter("e1_cold.csv", runId, o.label, `bench/cold.ts ${args.join(" ")}`);
const last: Record<string, string> = {};
const sessions: Record<string, Api> = {};

async function neonState(): Promise<string> {
  const key = process.env.NEON_API_KEY;
  const project = process.env.NEON_PROJECT_ID;
  if (!key || !project) return "desconocido";
  const r = await request(`https://console.neon.tech/api/v2/projects/${project}/endpoints`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" } });
  if (!r.ok) return `error_${r.status}`;
  const eps = json<{ endpoints: { type: string; current_state: string }[] }>(r).endpoints;
  return eps.find((e) => e.type === "read_write")?.current_state ?? "?";
}

for (let tick = 1; tick <= count; tick++) {
  const order = [...targets].sort(() => Math.random() - 0.5);
  const db = await neonState();
  for (const t of order) {
    const base = targetUrl(t);
    const cfg = { intervalMin, neonBefore: db, order: order.join(">") };
    const w = (metrica: string, valor: number | string, unidad: string) => csv.write({ experimento: "E1", objetivo: t, config: cfg, metrica, muestra: tick, valor, unidad });
    const h = await request(`${base}/health`, { agent: "fresh", timeoutMs: 180_000 });
    const hb = h.ok ? json<{ instance: { id: string; seq: number; uptimeMs: number } }>(h).instance : null;
    const cold = hb ? hb.seq === 1 || (last[t] !== undefined && last[t] !== hb.id) : false;
    if (hb) last[t] = hb.id;
    w("health_ttfb_ms", h.ttfbMs.toFixed(0), "ms");
    w("health_total_ms", h.totalMs.toFixed(0), "ms");
    w("health_status", h.status, "http");
    w("runtime_cold", cold ? 1 : 0, "bool");
    w("instance_uptime_ms", hb?.uptimeMs ?? -1, "ms");
    // Sesión: se reutiliza la cookie (como un usuario que vuelve), pero con conexión TCP nueva.
    if (!sessions[t]) {
      sessions[t] = new Api(base);
      await sessions[t].login(process.env.BENCH_USER_EMAIL!, process.env.BENCH_USER_PASSWORD!).catch(() => {});
    }
    const code = m.codesExisting[tick % m.codesExisting.length];
    const r = await sessions[t].get(`/pieces/by-code/${encodeURIComponent(code)}`, { agent: "fresh", timeoutMs: 180_000 });
    w("bycode_total_ms", r.totalMs.toFixed(0), "ms");
    w("bycode_status", r.status, "http");
    w("bycode_server_dbconn_ms", r.server.dbconn?.dur ?? -1, "ms");
    w("bycode_server_db_ms", r.server.db?.dur ?? -1, "ms");
    w("bycode_server_app_ms", r.server.app?.dur ?? -1, "ms");
    console.log(
      `${new Date().toISOString()} #${tick} ${t.padEnd(8)} neon=${db.padEnd(6)} health=${h.ttfbMs.toFixed(0)}ms frío=${cold ? "sí" : "no"} by-code=${r.totalMs.toFixed(0)}ms dbconn=${r.server.dbconn?.dur?.toFixed(0) ?? "?"}ms`,
    );
  }
  if (tick < count) await sleep(intervalMin * 60_000);
}
console.log(`CSV: ${csv.file}`);
