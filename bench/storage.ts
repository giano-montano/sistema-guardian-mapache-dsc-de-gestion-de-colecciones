// E7 — tamaño real de la BD por tabla (heap, índices, TOAST) contra las cuotas de almacenamiento.
//
//   npx tsx bench/storage.ts --target local --label base-20k
//   npx tsx bench/storage.ts --target cloudrun --label con-embeddings
//
// Etiquetas sugeridas (en este orden): base-20k → tras /lab/staging/purge → con-embeddings.
// Así se ve cuánto pesa cada decisión: retener staging y archivos, auditoría, vectores.
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, opt, targetUrl } from "./lib/env.ts";
import { newRunId, origin } from "./lib/meta.ts";

const target = opt("target", "local")!;
const label = opt("label", "snapshot")!;
const api = new Api(targetUrl(target));
const r = await api.lab("GET", "/info");
if (!r.ok) throw new Error(`HTTP ${r.status}`);
const info = json<{ counts: Record<string, number>; db: { dbBytes: number; version: string }; tables: { table: string; total_bytes: number; heap_bytes: number; index_bytes: number; toast_bytes: number }[] }>(r);
const o = await origin();
const csv = new CsvWriter("e7_storage.csv", newRunId("E7-storage"), o.label, `bench/storage.ts ${args.join(" ")}`);
const MB = 1024 * 1024;
const LIMITS: [string, number, string][] = [
  ["Neon Free (por proyecto)", 1024, "https://neon.com/pricing (1 GB/proyecto, consultado 2026-10-08)"],
  ["Supabase Free (BD)", 500, "https://supabase.com/pricing"],
];
console.log(`${label} · ${info.counts.active} piezas activas · BD total ${(info.db.dbBytes / MB).toFixed(1)} MB\n`);
console.log("tabla                       total MB   heap   índices  toast");
for (const t of info.tables.slice(0, 15)) {
  console.log(`${t.table.padEnd(26)} ${(t.total_bytes / MB).toFixed(1).padStart(8)} ${(t.heap_bytes / MB).toFixed(1).padStart(6)} ${(t.index_bytes / MB).toFixed(1).padStart(8)} ${(t.toast_bytes / MB).toFixed(1).padStart(6)}`);
  csv.write({ experimento: "E7", objetivo: target, config: { label, pieces: info.counts.active }, metrica: `table_bytes:${t.table}`, muestra: 1, valor: t.total_bytes, unidad: "bytes" });
}
csv.write({ experimento: "E7", objetivo: target, config: { label, pieces: info.counts.active }, metrica: "db_bytes", muestra: 1, valor: info.db.dbBytes, unidad: "bytes" });
console.log();
for (const [name, mb, src] of LIMITS) console.log(`${name.padEnd(26)} ${mb} MB → ${((100 * info.db.dbBytes) / (mb * MB)).toFixed(1)} % usado   (${src})`);
console.log(`\nNota: el tamaño en disco local (Postgres en Docker) es una aproximación; Neon mide "logical size" (bench/neon-usage.ts).`);
