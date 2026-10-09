// Perfilador del Excel que NO imprime valores de celdas (RNF-18, Ley 29733).
// Solo emite: nombres de hojas, dimensiones, encabezados, tipos, tasa de llenado,
// cardinalidad, longitudes, máscaras de formato truncadas y conteos de señales de datos personales.
//
// Uso:
//   npm run profile-excel -w tools -- <archivo> --shape                 # forma de las primeras filas (sin valores)
//   npm run profile-excel -w tools -- <archivo> --sheet Inventario --header-row 1
//   npm run profile-excel -w tools -- <archivo> --sheet Inventario --json data/private/profile.json
//   ... --json tools/fixtures/matp-inventario.profile.json --public
//
// --public quita además las máscaras de las columnas con encabezado sensible o con señales de
// nombres propios, y los conteos de señales. Es la versión que se puede commitear para que otros
// generen el mismo sintético sin acceso al Excel.
//
// --json escribe las mismas estadísticas en formato máquina (entrada de tools/synth) y
// solo imprime un resumen de una línea. Tampoco contiene valores: solo conteos y máscaras.
import * as XLSX from "xlsx";
import * as fs from "node:fs";
import * as path from "node:path";

XLSX.set_fs(fs);

const args = process.argv.slice(2);
// npm -w ejecuta en tools/; las rutas relativas se resuelven desde donde se lanzó el comando.
const fromCwd = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p);
const file = args[0] ? fromCwd(args[0]) : undefined;
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) throw new Error("Falta la ruta del archivo");

const wb = XLSX.readFile(file, { cellDates: true, dense: true });

if (args.includes("--shape")) {
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, defval: null });
    console.log(`\n# Hoja "${name}"  ref=${ws["!ref"] ?? "-"}  filas=${rows.length}  celdas_combinadas=${ws["!merges"]?.length ?? 0}`);
    // Por fila: cuántas celdas no vacías y cuántas son texto/número/fecha. Sin valores.
    rows.slice(0, 15).forEach((r, i) => {
      const cells = (r ?? []).filter((v) => v !== null && v !== "");
      const t = { s: 0, n: 0, d: 0, b: 0 };
      for (const v of cells) {
        if (v instanceof Date) t.d++;
        else if (typeof v === "number") t.n++;
        else if (typeof v === "boolean") t.b++;
        else t.s++;
      }
      console.log(`fila ${i + 1}: no_vacías=${cells.length}  texto=${t.s} num=${t.n} fecha=${t.d} bool=${t.b}`);
    });
  }
  process.exit(0);
}

const sheetName = opt("--sheet") ?? wb.SheetNames[0];
const headerRow = Number(opt("--header-row") ?? "1");
const jsonOut = opt("--json") ? fromCwd(opt("--json")!) : undefined;
const ws = wb.Sheets[sheetName];
const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: null });
const header = (rows[headerRow - 1] ?? []).map((h) => (h === null ? "" : String(h).replace(/\s+/g, " ").trim()));
const data = rows.slice(headerRow);
const width = Math.max(header.length, ...data.map((r) => r.length));

// Máscara: letras → A/a, dígitos → 9, resto se conserva; runs comprimidos (A{5}); truncada.
function mask(s: string): string {
  const m = s
    .replace(/[A-ZÁÉÍÓÚÑÜ]/g, "A")
    .replace(/[a-záéíóúñü]/g, "a")
    .replace(/[0-9]/g, "9")
    .replace(/(.)\1{2,}/g, (run, c) => `${c}{${run.length}}`);
  return m.length > 24 ? m.slice(0, 24) + "…" : m;
}

const PII_HEADER =
  /donan|donac|nombre|propiet|comodat|dni|doc|tel[eé]f|celular|correo|mail|direcc|domic|valor|precio|tasac|costo|monto|adquisic|proceden|vendedor|colector|recolector|observ|nota|coment|firma|responsab|persona/i;
const SIGNALS: Record<string, RegExp> = {
  email: /[^\s@]+@[^\s@]+\.[^\s@]+/,
  dni8: /(^|\D)\d{8}(\D|$)/,
  cel9: /(^|\D)9\d{8}(\D|$)/,
  ruc11: /(^|\D)(10|20)\d{9}(\D|$)/,
  moneda: /S\/\.?|US\$|\$|soles|dólares|dolares/i,
  tratamiento: /\b(sr|sra|srta|dr|dra|don|doña)\.?\s/i,
  nombre_propio: /\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?\b/,
};

// Cubetas de longitud de texto para que el generador sintético reproduzca la distribución.
const LEN_BUCKETS = [0, 5, 10, 20, 40, 80, 160, 320, 640, 1280, 2560, 32767];

export interface ColumnProfile {
  index: number;
  letter: string;
  header: string;
  filled: number;
  rows: number;
  distinct: number;
  types: { s: number; n: number; d: number; b: number };
  text?: { p50: number; p95: number; max: number; lenHist: number[]; multiline: number; masks: [string, number][] };
  numbers?: { integers: number; digits: [number, number][]; min: number; max: number };
  dates?: { yearMin: number; yearMax: number };
  signals: Record<string, number>;
  sensitiveHeader: boolean;
}

const profiles: ColumnProfile[] = [];

for (let c = 0; c < width; c++) {
  const vals = data.map((r) => r[c]).filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
  const types = { s: 0, n: 0, d: 0, b: 0 };
  const lens: number[] = [];
  const lenHist = new Array(LEN_BUCKETS.length - 1).fill(0);
  const masks = new Map<string, number>();
  const signals: Record<string, number> = {};
  const numDigits = new Map<number, number>();
  let intCount = 0;
  let multiline = 0;
  let nMin = Infinity;
  let nMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of vals) {
    if (v instanceof Date) {
      types.d++;
      yMin = Math.min(yMin, v.getFullYear());
      yMax = Math.max(yMax, v.getFullYear());
      continue;
    }
    if (typeof v === "number") {
      types.n++;
      if (Number.isInteger(v)) intCount++;
      nMin = Math.min(nMin, v);
      nMax = Math.max(nMax, v);
      const d = String(Math.trunc(Math.abs(v))).length;
      numDigits.set(d, (numDigits.get(d) ?? 0) + 1);
      continue;
    }
    if (typeof v === "boolean") {
      types.b++;
      continue;
    }
    types.s++;
    const s = String(v).trim();
    lens.push(s.length);
    if (s.includes("\n")) multiline++;
    const bi = LEN_BUCKETS.findIndex((b, i) => s.length >= b && s.length < (LEN_BUCKETS[i + 1] ?? Infinity));
    lenHist[Math.max(0, Math.min(lenHist.length - 1, bi))]++;
    const m = mask(s);
    masks.set(m, (masks.get(m) ?? 0) + 1);
    for (const [k, re] of Object.entries(SIGNALS)) if (re.test(s)) signals[k] = (signals[k] ?? 0) + 1;
  }
  const distinct = new Set(vals.map((v) => (v instanceof Date ? v.toISOString() : String(v).trim()))).size;
  lens.sort((a, b) => a - b);
  const p = (q: number) => (lens.length ? lens[Math.min(lens.length - 1, Math.floor(q * lens.length))] : 0);
  const name = header[c] || "(sin encabezado)";
  profiles.push({
    index: c,
    letter: XLSX.utils.encode_col(c),
    header: name,
    filled: vals.length,
    rows: data.length,
    distinct,
    types,
    text: types.s
      ? {
          p50: p(0.5),
          p95: p(0.95),
          max: lens.at(-1) ?? 0,
          lenHist,
          multiline,
          masks: [...masks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
        }
      : undefined,
    numbers: types.n
      ? { integers: intCount, digits: [...numDigits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6), min: nMin, max: nMax }
      : undefined,
    dates: types.d ? { yearMin: yMin, yearMax: yMax } : undefined,
    signals,
    sensitiveHeader: PII_HEADER.test(name),
  });
}

if (jsonOut) {
  fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
  const out = {
    generatedAt: new Date().toISOString(),
    sourceFile: args.includes("--public") ? "(omitido)" : path.basename(file),
    sheet: sheetName,
    headerRow,
    rows: data.length,
    columns: width,
    merges: ws["!merges"]?.length ?? 0,
    lenBuckets: LEN_BUCKETS,
    profiles: args.includes("--public")
      ? profiles.map((p) => {
          const risky = p.sensitiveHeader || (p.signals.nombre_propio ?? 0) > 0 || (p.signals.tratamiento ?? 0) > 0;
          return { ...p, signals: {}, text: p.text && risky ? { ...p.text, masks: [] as [string, number][] } : p.text };
        })
      : profiles,
  };
  fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2));
  console.log(`perfil → ${jsonOut}  hoja="${sheetName}" filas=${data.length} columnas=${width}`);
  process.exit(0);
}

console.log(`hoja="${sheetName}" fila_encabezado=${headerRow} filas_datos=${data.length} columnas=${width}`);
console.log(`celdas_combinadas=${ws["!merges"]?.length ?? 0}\n`);

for (const pr of profiles) {
  const { types } = pr;
  console.log(`[${pr.letter}] ${pr.header}${pr.sensitiveHeader ? "   ⚠ ENCABEZADO_SENSIBLE" : ""}`);
  console.log(
    `    llenado=${pr.filled}/${pr.rows} (${((100 * pr.filled) / Math.max(1, pr.rows)).toFixed(0)}%)` +
      `  distintos=${pr.distinct}  tipos: texto=${types.s} num=${types.n} fecha=${types.d} bool=${types.b}`,
  );
  if (pr.text) {
    console.log(`    long_texto p50=${pr.text.p50} p95=${pr.text.p95} max=${pr.text.max}  multilínea=${pr.text.multiline}`);
    console.log(`    máscaras: ${pr.text.masks.slice(0, 3).map(([m, n]) => `"${m}"×${n}`).join("  ")}`);
  }
  if (pr.numbers) {
    const dig = pr.numbers.digits.slice(0, 4);
    console.log(`    números: enteros=${pr.numbers.integers}/${types.n}  dígitos: ${dig.map(([d, n]) => `${d}d×${n}`).join(" ")}`);
  }
  if (pr.dates) console.log(`    fechas: años ${pr.dates.yearMin}–${pr.dates.yearMax}`);
  const sig = Object.entries(pr.signals).filter(([, n]) => n > 0);
  if (sig.length) console.log(`    señales: ${sig.map(([k, n]) => `${k}=${n}`).join(" ")}`);
}
