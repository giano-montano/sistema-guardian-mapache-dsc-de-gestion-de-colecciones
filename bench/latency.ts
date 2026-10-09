// E1.3 / E2 / E3 / E8 — latencia en caliente de un escenario, intercalando objetivos.
//
//   npx tsx bench/latency.ts --targets cloudrun,render --scenario by-code --n 300 --warmup 30
//   npx tsx bench/latency.ts --targets cloudrun --scenario semantic --n 100 --query "variant=external"
//
// Intercalar (A,B,A,B…) en vez de correr A completo y luego B evita que una variación de la red de
// Lima a una hora concreta caiga entera sobre un solo candidato. Cada muestra va al CSV con su
// desglose: red (dns/tcp/tls), TTFB, y lo que el servidor dice de sí mismo (app, db, dbconn, auth, emb).
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, opt, targetUrl } from "./lib/env.ts";
import { acquireLock, loadManifest, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { SCENARIOS, scenarioPath, verdict, type Scenario } from "./lib/scenarios.ts";
import { fmt, summary } from "./lib/stats.ts";

const targets = opt("targets", opt("target", "local"))!.split(",");
const scenario = opt("scenario", "by-code") as Scenario;
if (!SCENARIOS.includes(scenario)) throw new Error(`--scenario debe ser uno de ${SCENARIOS.join(", ")}`);
const n = Number(opt("n", "200"));
const warmup = Number(opt("warmup", "20"));
const pauseMs = Number(opt("pause-ms", "100"));
const extraQuery = opt("query");
const user = opt("user", process.env.BENCH_USER_EMAIL)!;
const experiment = opt("exp", "E1")!;
const m = loadManifest(opt("manifest"));

const runId = newRunId(`${experiment}-latency-${scenario}`);
acquireLock(runId);
const ctx: Record<string, unknown> = { scenario, n, warmup, user, extraQuery, targets: {} };
const clients: Record<string, Api> = {};
for (const t of targets) {
  const pf = await preflight(t, targetUrl(t), { manifest: opt("manifest") });
  printChecks(t, pf.checks);
  if (!pf.ok && !flag("skip-preflight")) throw new Error(`preflight de ${t} falló`);
  (ctx.targets as Record<string, unknown>)[t] = { health: pf.health, origin: pf.origin };
  clients[t] = new Api(targetUrl(t));
  await clients[t].login(user, process.env.BENCH_USER_PASSWORD!);
}
const origin = Object.values(ctx.targets as Record<string, { origin: { label: string } }>)[0].origin.label;
saveRun(runId, ctx);
const csv = new CsvWriter(`${experiment.toLowerCase()}_latency.csv`, runId, origin, `bench/latency.ts ${args.join(" ")}`);

const samples: Record<string, number[]> = Object.fromEntries(targets.map((t) => [t, []]));
const errors: Record<string, number> = Object.fromEntries(targets.map((t) => [t, 0]));
for (let i = -warmup; i < n; i++) {
  const order = i % 2 === 0 ? targets : [...targets].reverse();
  for (const t of order) {
    const health = (ctx.targets as Record<string, { health: { config: Record<string, unknown> } }>)[t].health;
    const p0 = scenarioPath(scenario, m);
    const path = extraQuery ? `${p0}${p0.includes("?") ? "&" : "?"}${extraQuery}` : p0;
    const r = await clients[t].get(path);
    if (i < 0) continue; // calentamiento: no se registra
    // Error = red caída o 5xx; un 404 por permisos es una respuesta válida y sí cuenta como latencia.
    if (r.status === 0 || r.status >= 500) errors[t]++;
    else samples[t].push(r.totalMs);
    const cfg = { scenario, region: health?.config?.platform, importMode: health?.config?.importMode, extra: extraQuery };
    const base = { experimento: experiment, objetivo: t, config: cfg, muestra: i + 1 };
    csv.write({ ...base, metrica: "total_ms", valor: r.totalMs.toFixed(1), unidad: "ms" });
    csv.write({ ...base, metrica: "ttfb_ms", valor: r.ttfbMs.toFixed(1), unidad: "ms" });
    csv.write({ ...base, metrica: "status", valor: r.status, unidad: "http" });
    for (const k of ["app", "db", "dbconn", "auth", "authz", "emb", "vec"])
      if (r.server[k]?.dur !== undefined) csv.write({ ...base, metrica: `server_${k}_ms`, valor: r.server[k].dur!, unidad: "ms" });
    if (r.server.dbrx?.desc) csv.write({ ...base, metrica: "db_rx_bytes", valor: r.server.dbrx.desc, unidad: "bytes" });
    csv.write({ ...base, metrica: "wire_bytes", valor: r.wireBytes, unidad: "bytes" });
    if (scenario === "semantic" && r.ok) {
      const j = json<{ returned: number; dropped?: number }>(r);
      csv.write({ ...base, metrica: "returned", valor: j.returned, unidad: "items" });
      if (j.dropped !== undefined) csv.write({ ...base, metrica: "dropped", valor: j.dropped, unidad: "items" });
    }
    if (pauseMs) await sleep(pauseMs);
  }
}

console.log(`\n${scenario} · n=${n} por objetivo · run ${runId}`);
console.log("objetivo   n    p50     p95   [IC95 p95]       max    errores  RNF-04");
for (const t of targets) {
  const s = summary(samples[t]);
  console.log(
    `${t.padEnd(9)} ${String(s.n).padStart(4)} ${fmt(s.p50).padStart(6)} ${fmt(s.p95).padStart(7)}  [${fmt(s.p95ci[0])}–${fmt(s.p95ci[1])}]`.padEnd(48) +
      `${fmt(s.max).padStart(6)}   ${String(errors[t]).padStart(5)}    ${verdict(s.p95)}`,
  );
}
console.log(`\nCSV: ${csv.file}`);
