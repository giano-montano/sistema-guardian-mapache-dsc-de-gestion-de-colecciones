// E5b — consumo de Cloud Run en UNIDADES DE CAPA GRATUITA, leído de Cloud Monitoring (no de la factura).
//
//   npx tsx bench/cloudrun-usage.ts --hours 24
//   npx tsx bench/cloudrun-usage.ts --since 2026-10-10T14:00:00Z --until 2026-10-10T16:00:00Z
//
// Métricas (https://cloud.google.com/monitoring/api/metrics_gcp_p_z#gcp-run):
//   container/cpu/allocation_time      → vCPU-s
//   container/memory/allocation_time   → GiB-s
//   container/billable_instance_time   → s de instancia facturable
//   request_count                      → requests
//   container/network/sent_bytes_count → bytes enviados (egress)
// Requiere `gcloud auth login` (usa gcloud auth print-access-token).
import { execSync } from "node:child_process";
import { CsvWriter } from "./lib/csv.ts";
import { args, need, opt } from "./lib/env.ts";
import { request, json } from "./lib/http.ts";
import { newRunId, origin } from "./lib/meta.ts";

const project = need("GCP_PROJECT_ID");
const service = opt("service", process.env.CLOUD_RUN_SERVICE || "mapache-lab-api")!;
const until = opt("until") ? new Date(opt("until")!) : new Date();
const since = opt("since") ? new Date(opt("since")!) : new Date(until.getTime() - Number(opt("hours", "24")) * 3600_000);
const token = execSync("gcloud auth print-access-token", { encoding: "utf8" }).trim();

const METRICS: [string, string, string][] = [
  ["run.googleapis.com/container/cpu/allocation_time", "vcpu_seconds", "vCPU-s"],
  ["run.googleapis.com/container/memory/allocation_time", "gib_seconds", "GiB-s"],
  ["run.googleapis.com/container/billable_instance_time", "billable_instance_seconds", "s"],
  ["run.googleapis.com/request_count", "requests", "count"],
  ["run.googleapis.com/container/network/sent_bytes_count", "sent_bytes", "bytes"],
];

async function total(metric: string, extraFilter = "") {
  const p = new URLSearchParams({
    filter: `metric.type="${metric}" AND resource.labels.service_name="${service}"${extraFilter}`,
    "interval.startTime": since.toISOString(),
    "interval.endTime": until.toISOString(),
    "aggregation.alignmentPeriod": `${Math.max(60, Math.round((until.getTime() - since.getTime()) / 1000))}s`,
    "aggregation.perSeriesAligner": "ALIGN_SUM",
    "aggregation.crossSeriesReducer": "REDUCE_SUM",
  });
  const r = await request(`https://monitoring.googleapis.com/v3/projects/${project}/timeSeries?${p}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${metric}: HTTP ${r.status} ${r.body.toString().slice(0, 300)}`);
  const ts = json<{ timeSeries?: { points: { value: { doubleValue?: number; int64Value?: string } }[] }[] }>(r).timeSeries ?? [];
  return ts.flatMap((s) => s.points).reduce((acc, pt) => acc + Number(pt.value.doubleValue ?? pt.value.int64Value ?? 0), 0);
}

const o = await origin();
const csv = new CsvWriter("e5_cloudrun_usage.csv", newRunId("E5-cloudrun-usage"), o.label, `bench/cloudrun-usage.ts ${args.join(" ")}`);
const FREE: Record<string, number> = { vcpu_seconds: 180_000, gib_seconds: 360_000, requests: 2_000_000 };
console.log(`${service} · ${since.toISOString()} → ${until.toISOString()}`);
for (const [metric, name, unit] of METRICS) {
  const v = await total(metric);
  csv.write({ experimento: "E5", objetivo: "cloudrun", config: { service, since: since.toISOString(), until: until.toISOString() }, metrica: name, muestra: 1, valor: v, unidad: unit });
  const free = FREE[name];
  console.log(`  ${name.padEnd(26)} ${v.toLocaleString("es-PE", { maximumFractionDigits: 1 }).padStart(14)} ${unit}${free ? `   (${((100 * v) / free).toFixed(3)} % de la capa gratuita mensual por request)` : ""}`);
}
console.log("Capa gratuita (facturación por request): 180 000 vCPU-s, 360 000 GiB-s, 2 M requests/mes. Por instancia: 240 000 vCPU-s, 450 000 GiB-s.");
console.log("Fuente: https://cloud.google.com/run/pricing — anota la fecha de consulta en RESULTS.md.");
