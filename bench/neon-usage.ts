// E2 / E7 — consumo oficial de Neon según su API (fuente de verdad para la capa gratuita).
//
//   npx tsx bench/neon-usage.ts snapshot --label antes-de-carga
//   ... (corre un experimento) ...
//   npx tsx bench/neon-usage.ts snapshot --label despues-de-carga
//   npx tsx bench/neon-usage.ts diff --from antes-de-carga --to despues-de-carga
//
// Campos del proyecto (API v2): data_transfer_bytes (egress), compute_time_seconds, active_time_seconds,
// synthetic_storage_size, written_data_bytes. Ver https://api-docs.neon.tech/reference/getproject
import * as fs from "node:fs";
import { CsvWriter } from "./lib/csv.ts";
import { args, fromRoot, need, opt } from "./lib/env.ts";
import { request, json } from "./lib/http.ts";
import { newRunId, origin } from "./lib/meta.ts";

const FIELDS = ["data_transfer_bytes", "compute_time_seconds", "active_time_seconds", "cpu_used_sec", "synthetic_storage_size", "written_data_bytes", "logical_size"];
const store = fromRoot("results/raw/runs/neon-snapshots.json");
const snaps: Record<string, Record<string, number | string>> = fs.existsSync(store) ? JSON.parse(fs.readFileSync(store, "utf8")) : {};

if (args[0] === "snapshot") {
  const label = opt("label", new Date().toISOString())!;
  const r = await request(`https://console.neon.tech/api/v2/projects/${need("NEON_PROJECT_ID")}`, { headers: { authorization: `Bearer ${need("NEON_API_KEY")}` } });
  if (!r.ok) throw new Error(`Neon API ${r.status}: ${r.body.toString().slice(0, 300)}`);
  const p = json<{ project: Record<string, unknown> }>(r).project;
  const brs = await request(`https://console.neon.tech/api/v2/projects/${need("NEON_PROJECT_ID")}/branches`, { headers: { authorization: `Bearer ${need("NEON_API_KEY")}` } });
  const logical = brs.ok ? json<{ branches: { logical_size?: number }[] }>(brs).branches.reduce((s, b) => s + (b.logical_size ?? 0), 0) : 0;
  const snap: Record<string, number | string> = { at: new Date().toISOString(), logical_size: logical };
  for (const f of FIELDS) if (typeof p[f] === "number") snap[f] = p[f] as number;
  snaps[label] = snap;
  fs.mkdirSync(fromRoot("results/raw/runs"), { recursive: true });
  fs.writeFileSync(store, JSON.stringify(snaps, null, 2));
  const o = await origin();
  const csv = new CsvWriter("e2_neon_usage.csv", newRunId("E2-neon-usage"), o.label, `bench/neon-usage.ts ${args.join(" ")}`);
  for (const [k, v] of Object.entries(snap)) if (typeof v === "number") csv.write({ experimento: "E2", objetivo: "neon", config: { label }, metrica: k, muestra: 1, valor: v, unidad: k.endsWith("seconds") || k.endsWith("_sec") ? "s" : "bytes" });
  console.log(label, snap);
} else if (args[0] === "diff") {
  const a = snaps[opt("from")!];
  const b = snaps[opt("to")!];
  if (!a || !b) throw new Error(`etiquetas disponibles: ${Object.keys(snaps).join(", ")}`);
  for (const f of [...FIELDS]) if (typeof a[f] === "number" && typeof b[f] === "number") console.log(`${f.padEnd(24)} ${(Number(b[f]) - Number(a[f])).toLocaleString("es-PE")}`);
  console.log(`(Neon actualiza estos contadores con retraso: espera unos minutos tras el experimento antes del segundo snapshot.)`);
} else console.log("uso: neon-usage.ts snapshot --label X | diff --from X --to Y");
