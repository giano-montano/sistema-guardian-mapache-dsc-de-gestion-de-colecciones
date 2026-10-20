// AWS académica (D-19, RNF-04): arranque en frío de la Lambda. Es el equivalente del frío provocado de E1.
//
//   npx tsx bench/cold-lambda.ts --target aws --count 5
//
// En cada vuelta se cambia la descripción de la función (eso obliga a crear instancias nuevas) y se mide
// el PRIMER request de punta a punta: un by-code con una sesión ya iniciada, como el usuario que vuelve a
// la pantalla de búsqueda. La RDS no escala a cero, así que el frío es solo de la Lambda: lectura de los
// secretos de SSM, carga de módulos (BetterAuth incluido) y conexión TLS nueva a la BD.
// Del lado del servidor se leen de CloudWatch el "Init Duration" de Lambda y el log "lambda init".
import { execFileSync } from "node:child_process";
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, need, opt, targetUrl } from "./lib/env.ts";
import { request } from "./lib/http.ts";
import { acquireLock, loadManifest, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { verdict } from "./lib/scenarios.ts";

const target = opt("target", "aws")!;
const base = targetUrl(target);
const count = Number(opt("count", "5"));
const fn = need("AWS_FUNCTION_NAME");
const m = loadManifest(opt("manifest"));
const runId = newRunId(`E1-cold-lambda-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const csv = new CsvWriter("e1_cold.csv", runId, pf.origin.label, `bench/cold-lambda.ts ${args.join(" ")}`);
const aws = (...a: string[]) => execFileSync("aws", [...a, "--region", "us-east-1", "--output", "json"], { encoding: "utf8" });

const api = new Api(base);
await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
const code = m.codesExisting[3];

const filas: Record<string, number | string>[] = [];
for (let i = 1; i <= count; i++) {
  aws("lambda", "update-function-configuration", "--function-name", fn, "--description", `frio ${runId} ${i}`, "--query", "LastUpdateStatus");
  execFileSync("aws", ["lambda", "wait", "function-updated-v2", "--function-name", fn, "--region", "us-east-1"]);
  await sleep(2000);
  const desde = Date.now();
  const t = await api.get(`/pieces/by-code/${encodeURIComponent(code)}`, { agent: "fresh" });
  const h = await request(base + "/health", { agent: "fresh" });
  const hb = json<{ instance: { id: string; seq: number; uptimeMs: number } }>(h);
  // CloudWatch tarda unos segundos en tener el REPORT
  let initLambda = NaN;
  let initApp = NaN;
  let ssm = NaN;
  for (let k = 0; k < 10 && Number.isNaN(initLambda); k++) {
    await sleep(3000);
    const ev = JSON.parse(aws("logs", "filter-log-events", "--log-group-name", `/aws/lambda/${fn}`, "--start-time", String(desde - 5000), "--query", "events[].message")) as string[];
    for (const msg of ev) {
      const r = msg.match(/Init Duration: ([\d.]+) ms/);
      if (r) initLambda = Number(r[1]);
      if (msg.includes('"lambda init"')) {
        const j = JSON.parse(msg.slice(msg.indexOf("{")));
        initApp = j.initMs;
        ssm = j.ssmMs;
      }
    }
  }
  const fila = {
    vuelta: i,
    status: t.status,
    bycode_total_ms: +t.totalMs.toFixed(0),
    bycode_ttfb_ms: +t.ttfbMs.toFixed(0),
    red_ms: +(t.dnsMs + t.tcpMs + t.tlsMs).toFixed(0),
    app_ms: t.server.app?.dur ?? NaN,
    dbconn_ms: t.server.dbconn?.dur ?? NaN,
    init_lambda_ms: initLambda,
    init_app_ms: initApp,
    ssm_ms: ssm,
    instancia_uptime_ms: hb.instance.uptimeMs,
  };
  filas.push(fila);
  for (const [k, v] of Object.entries(fila))
    if (k !== "vuelta") csv.write({ experimento: "E1", objetivo: target, config: { frio: "lambda" }, metrica: `cold_${k}`, muestra: i, valor: v, unidad: k.endsWith("_ms") ? "ms" : "" });
  console.log(JSON.stringify(fila));
}
const peor = Math.max(...filas.map((f) => Number(f.bycode_total_ms)));
console.log(`\npeor by-code en frío: ${peor} ms → RNF-04: ${verdict(peor)}`);
saveRun(runId, { target, count, filas, health: pf.health, origin: pf.origin });
