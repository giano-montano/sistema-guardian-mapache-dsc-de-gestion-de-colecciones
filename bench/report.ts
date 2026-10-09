// Resume un CSV crudo en tablas markdown listas para pegar en results/RESULTS.md.
//
//   npx tsx bench/report.ts results/raw/e1_latency.csv [--run <run_id>] [--metric total_ms] [--by objetivo,config.scenario]
//
// Agrupa por las columnas de --by (admite claves del JSON de config con "config.<clave>") y calcula
// n, p50, p95 con IC95 por bootstrap y máx. Nunca descarta valores atípicos: los reporta en máx.
import { readCsv } from "./lib/csv.ts";
import { args, fromRoot, opt } from "./lib/env.ts";
import { fmt, summary } from "./lib/stats.ts";

const file = args.find((a) => !a.startsWith("--") && /\.csv$/.test(a));
if (!file) throw new Error("uso: report.ts <archivo.csv> [--run id] [--metric m] [--by col,config.key]");
const rows = readCsv(fromRoot(file));
const run = opt("run");
const metric = opt("metric");
const by = opt("by", "objetivo,metrica")!.split(",");

const get = (r: Record<string, string>, k: string) => {
  if (!k.startsWith("config.")) return r[k];
  try {
    return String(JSON.parse(r.config)[k.slice(7)] ?? "");
  } catch {
    return "";
  }
};
const groups = new Map<string, { vals: number[]; meta: Record<string, string> }>();
for (const r of rows) {
  if (run && r.run_id !== run) continue;
  if (metric && r.metrica !== metric) continue;
  const v = Number(r.valor);
  if (!Number.isFinite(v)) continue;
  const key = by.map((k) => get(r, k)).join(" · ");
  const g = groups.get(key) ?? { vals: [], meta: { fecha: r.fecha_utc.slice(0, 10), origen: r.origen, run: r.run_id, unidad: r.unidad, comando: r.comando } };
  g.vals.push(v);
  groups.set(key, g);
}
console.log(`| ${by.join(" | ")} | n | p50 | p95 [IC95] | máx | unidad | fecha | run |`);
console.log(`|${by.map(() => "---").join("|")}|---|---|---|---|---|---|---|`);
for (const [k, g] of [...groups].sort()) {
  const s = summary(g.vals);
  console.log(`| ${k.split(" · ").join(" | ")} | ${s.n} | ${fmt(s.p50, 1)} | ${fmt(s.p95, 1)} [${fmt(s.p95ci[0], 0)}–${fmt(s.p95ci[1], 0)}] | ${fmt(s.max, 1)} | ${g.meta.unidad} | ${g.meta.fecha} | ${g.meta.run} |`);
}
const cmds = new Set([...groups.values()].map((g) => g.meta.comando));
console.log(`\nOrigen: ${[...new Set([...groups.values()].map((g) => g.meta.origen))].join(", ")} · Comando(s): ${[...cmds].map((c) => `\`${c}\``).join(", ")}`);
