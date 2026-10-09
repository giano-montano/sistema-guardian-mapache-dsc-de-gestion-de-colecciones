// Compara dos perfiles (real vs sintético) y dice qué tan fiel es el sintético. Solo estadísticas.
//
// Uso:
//   npm run profile-excel -w tools -- data/synth/matp-4380.xlsx --sheet Inventario --json data/synth/matp-4380.profile.json
//   npm run compare-profile -w tools -- data/private/profile.json data/synth/matp-4380.profile.json
//
// Criterios (decisión del agente, ver DECISIONS.md):
//   estructura (obligatorio): por columna |Δ llenado| ≤ 3 pp y |Δ proporción de texto| ≤ 5 pp;
//   volumen (obligatorio): caracteres de texto estimados por fila dentro de ±15 %;
//   longitudes p50/p95 por columna (aviso): ±35 %. En columnas categóricas cortas dependen de qué
//   valor resulta frecuente y casi no pesan en el tamaño.
// Lo que importa para la arquitectura es el tamaño del JSONB, el costo de parseo y la mezcla de
// tipos; no el contenido.
import * as fs from "node:fs";
import * as path from "node:path";

const fromCwd = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p);
const [aFile, bFile] = process.argv.slice(2).map(fromCwd);
if (!aFile || !bFile) throw new Error("Uso: compare-profile <real.json> <sintetico.json>");
const A = JSON.parse(fs.readFileSync(aFile, "utf8"));
const B = JSON.parse(fs.readFileSync(bFile, "utf8"));

const pct = (x: number) => `${(100 * x).toFixed(0)}%`;
let fails = 0;
let warns = 0;
// Volumen estimado de texto: punto medio de cada cubeta de longitud × celdas de texto.
const volume = (P: { lenBuckets: number[]; rows: number; profiles: { text?: { lenHist: number[]; max: number } }[] }) =>
  P.profiles.reduce((sum, c) => {
    if (!c.text) return sum;
    return sum + c.text.lenHist.reduce((s2, n, i) => s2 + n * Math.min((P.lenBuckets[i] + P.lenBuckets[i + 1]) / 2, c.text!.max), 0);
  }, 0) / P.rows;
console.log(`real=${A.rows} filas · sintético=${B.rows} filas · columnas ${A.columns} vs ${B.columns}\n`);
console.log("col | llenado real→sint | texto real→sint | len p50 | len p95 | ok");
for (const a of A.profiles) {
  const b = B.profiles.find((x: { header: string }) => x.header === a.header);
  if (!b) {
    console.log(`${a.letter} | FALTA en el sintético`);
    fails++;
    continue;
  }
  const fa = a.filled / a.rows;
  const fb = b.filled / b.rows;
  const ta = a.types.s / Math.max(1, a.filled);
  const tb = b.types.s / Math.max(1, b.filled);
  const within = (x?: number, y?: number) => x === undefined || y === undefined || x === 0 || Math.abs(y - x) / x <= 0.35 || Math.abs(y - x) <= 3;
  const ok = Math.abs(fa - fb) <= 0.03 && Math.abs(ta - tb) <= 0.05;
  const lenOk = within(a.text?.p50, b.text?.p50) && within(a.text?.p95, b.text?.p95);
  if (!ok) fails++;
  else if (!lenOk) warns++;
  console.log(
    `${a.letter} | ${pct(fa)}→${pct(fb)} | ${pct(ta)}→${pct(tb)} | ${a.text?.p50 ?? "-"}→${b.text?.p50 ?? "-"} | ${a.text?.p95 ?? "-"}→${b.text?.p95 ?? "-"} | ${!ok ? "✗" : lenOk ? "✓" : "~ longitud"}`,
  );
}
const va = volume(A);
const vb = volume(B);
const volOk = Math.abs(vb - va) / va <= 0.15;
console.log(`\nestructura: ${A.profiles.length - fails}/${A.profiles.length} columnas OK · avisos de longitud: ${warns}`);
console.log(
  `volumen de texto por fila: real≈${va.toFixed(0)} car. · sintético≈${vb.toFixed(0)} car. (${(((vb - va) / va) * 100).toFixed(1)} %) ${volOk ? "✓" : "✗"}`,
);
process.exitCode = fails > 0 || !volOk ? 1 : 0;
