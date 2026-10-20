// Generador de inventarios 100 % sintéticos con la FORMA del Excel real (RNF-18).
//
// Entrada: un perfil de estadísticas (tools/profile-excel --json), que no contiene valores.
// Reproduce por columna: tasa de llenado, mezcla de tipos (texto/número/fecha), cardinalidad,
// distribución de longitudes, celdas multilínea y máscaras de los códigos. El contenido sale
// de un vocabulario genérico (src/lib/vocab.ts) y de un PRNG con semilla: misma semilla, mismo archivo.
//
// Uso:
//   npm run synth -w tools -- --rows 20000 --seed 42 --out data/synth/matp-20k
//   npm run synth -w tools -- --rows 4380 --profile tools/fixtures/matp-inventario.profile.json --out data/synth/matp-4k
//
// Escribe <out>.xlsx, <out>.xls (BIFF8, salvo --formats) y <out>.manifest.json con los códigos
// existentes, sus variantes equivalentes (RF-41), las colecciones y el tesauro jerárquico (RF-42).
import * as XLSX from "xlsx";
import * as fs from "node:fs";
import * as path from "node:path";
import * as V from "./lib/vocab.ts";

XLSX.set_fs(fs);

const args = process.argv.slice(2);
const opt = (name: string, def?: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const fromCwd = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p);

const ROWS = Number(opt("--rows", "4380"));
const SEED = Number(opt("--seed", "42"));
// Primer número del código I. Para archivos de importación sobre una BD ya sembrada se usa un
// rango libre (p. ej. --code-start 20001) y así todas las filas son altas nuevas.
const CODE_START = Number(opt("--code-start", "1"));
const OUT = fromCwd(opt("--out", `data/synth/matp-${ROWS}`)!);
const FORMATS = (opt("--formats", "xlsx,xls") ?? "").split(",").filter(Boolean);
const PROFILE_CANDIDATES = [opt("--profile"), "data/private/profile.json", "tools/fixtures/matp-inventario.profile.json"].filter(
  Boolean,
) as string[];
const profileFile = PROFILE_CANDIDATES.map(fromCwd).find((p) => fs.existsSync(p));
if (!profileFile) throw new Error(`No encontré un perfil. Probé: ${PROFILE_CANDIDATES.join(", ")}`);

interface ColumnProfile {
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
}
const profile = JSON.parse(fs.readFileSync(profileFile, "utf8")) as {
  rows: number;
  lenBuckets: number[];
  profiles: ColumnProfile[];
};

// ---------- PRNG con semilla (mulberry32) ----------
let state = SEED >>> 0;
const rnd = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
// Frecuencias tipo Zipf: pocos valores muy repetidos y una cola larga, como en un inventario real.
const zipfPick = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(xs.length * Math.pow(rnd(), 2.2)))];
const pad = (n: number, w: number) => String(n).padStart(w, "0");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Máscara → valor: A mayúscula, a minúscula, 9 dígito, X{n} repetición; el resto se copia.
function fromMask(m: string): string {
  const expanded = m.replace(/…$/, "").replace(/(.)\{(\d+)\}/g, (_, c: string, n: string) => c.repeat(Number(n)));
  let out = "";
  for (const ch of expanded) {
    if (ch === "A") out += String.fromCharCode(65 + int(0, 25));
    else if (ch === "a") out += String.fromCharCode(97 + int(0, 25));
    else if (ch === "9") out += String(int(0, 9));
    else out += ch;
  }
  return out;
}
const weightedMask = (masks: [string, number][]) => {
  // El perfil público (tools/fixtures) trae las máscaras vacías en algunas columnas: se usa una genérica.
  if (!masks.length) return "A-9999";
  const total = masks.reduce((s, [, n]) => s + n, 0);
  let r = rnd() * total;
  for (const [m, n] of masks) if ((r -= n) <= 0) return m;
  return masks[0][0];
};

const persona = () => `${pick(V.NOMBRES)} ${pick(V.APELLIDOS)} ${pick(V.APELLIDOS)}`;
const lugar = () => {
  const [pais, cont] = rnd() < 0.92 ? V.PAISES[0] : pick(V.PAISES);
  return `${pick(V.LUGARES)}, ${pais}, ${cont}`;
};
function prosa(target: number): string {
  let s = "";
  while (s.length < target) {
    const f = `${pick(V.CONECTORES)} ${pick(V.FRASES)} ${pick(["en", "de", "con"])} ${pick(V.MATERIALES)}`;
    s += (s ? ". " : "") + f + (rnd() < 0.4 ? ` y ${pick(V.FRASES)}` : "");
  }
  return s.slice(0, Math.max(1, target)).trimEnd() + ".";
}

// ---------- Pools fijos (vocabularios cerrados no escalan con el número de filas) ----------
const poolOf = (size: number, gen: (i: number) => string) => {
  const set = new Set<string>();
  let guard = 0;
  while (set.size < size && guard++ < size * 50) set.add(gen(set.size));
  return [...set];
};
const COLECCIONES = poolOf(8, (i) => `Colección ${String.fromCharCode(65 + i)} - ${pick(["Arte religioso", "Textiles", "Cerámica", "Juguetería", "Platería", "Imaginería", "Mates", "Retablos"])}`);
const TIPOS = poolOf(83, () => `${pick(V.TIPOS_BASE)}${pick(V.TIPO_CALIFICADORES)}`);

// Tesauro sintético de 3 niveles: categoría raíz → subcategoría → tipo de bien (hoja). Insumo de RF-42.
const RAICES = ["Cerámica", "Textil", "Madera", "Metal", "Mate y calabaza", "Piedra", "Papel y pasta", "Instrumentos"];
const thesaurus: { label: string; parent: string | null }[] = [];
for (const r of RAICES) {
  thesaurus.push({ label: r, parent: null });
  for (let k = 1; k <= 3; k++) thesaurus.push({ label: `${r} - grupo ${k}`, parent: r });
}
for (const t of TIPOS) {
  const r = pick(RAICES);
  thesaurus.push({ label: t, parent: `${r} - grupo ${int(1, 3)}` });
}

// Ajusta un texto a la longitud muestreada del perfil: corta en un espacio o completa con vocabulario.
function fit(v: string, len: number): string {
  let s = v;
  while (s.length < len * 0.8) s += ` ${pick(rnd() < 0.5 ? V.MATERIALES : V.TECNICAS)}`;
  if (s.length > len) {
    const cut = s.lastIndexOf(" ", len);
    s = cut > 0 ? s.slice(0, cut) : s.slice(0, Math.max(1, len));
  }
  return s.replace(/(\s+y)?[\s,]*$/u, "") || v.slice(0, Math.max(1, len));
}

// Pools por columna: cada valor nace con una longitud muestreada del perfil de esa columna.
const pools = new Map<string, string[]>();
let poolCol: ColumnProfile | undefined;
const sized = (key: string, size: number, gen: () => string) => {
  if (!pools.has(key)) pools.set(key, poolOf(Math.max(1, size), () => (poolCol?.text ? fit(gen(), sampleLen(poolCol)) : gen())));
  return pools.get(key)!;
};

// ---------- Generadores semánticos por encabezado ----------
type Gen = (ctx: { row: number; col: ColumnProfile; len: number }) => string | number | Date;
const norm = (h: string) => h.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MESES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "set.", "oct.", "nov.", "dic."];
const rndDate = (c: ColumnProfile) => new Date(Date.UTC(int(c.dates?.yearMin ?? 1970, c.dates?.yearMax ?? 2024), int(0, 11), int(1, 28)));

let currentCollection = "";
let pucpSeq = CODE_START * 3;
const GENERATORS: [RegExp, Gen][] = [
  [/^n°$/, ({ row }) => row + 1],
  [/inventario matp/, ({ row }) => `I-${pad(row + CODE_START, 5)}`],
  [/codigo de la coleccion/, ({ col }) => (currentCollection ? currentCollection.slice(11, 12) + "AB" : "XYZ") + " " + pad(int(1, 999), 3) + (rnd() < (col.text?.multiline ?? 0) / Math.max(1, col.filled) ? "\n" + fromMask("AAA 999") : "")],
  [/inscripcion registro nacional/, () => pad(int(0, 999999), 6)],
  [/codigo de propietario/, ({ col }) => fromMask(weightedMask(col.text?.masks ?? [["A-9999-AAA/999-AAA", 1]]))],
  // PUCP casi único en el original (748 distintos de 749): secuencia con saltos al azar.
  [/codigo pucp/, () => (pucpSeq += int(1, 9))],
  [/otros codigos/, () => Array.from({ length: rnd() < 0.8 ? 3 : int(1, 2) }, () => pick([fromMask("AAA 999"), pad(int(1, 9999), 4), fromMask("A-9999")])).join(" / ")],
  [/nombre de la coleccion/, () => (currentCollection = zipfPick(COLECCIONES))],
  [/forma de adquisicion/, () => zipfPick(V.ADQUISICION)],
  [/autor/, ({ col }) => zipfPick(sized("autor", col.distinct, persona))],
  [/procedencia/, ({ col }) => zipfPick(sized("lugar", col.distinct, lugar))],
  [/epoca/, () => zipfPick(V.EPOCAS)],
  [/tipo de bien/, () => zipfPick(TIPOS)],
  [/titulo|denominacion/, ({ col }) => zipfPick(sized("titulo", col.distinct, () => `${pick(V.TIPOS_BASE)} ${pick(["de", "con"])} ${pick(V.MOTIVOS)}`))],
  [/^material/, ({ col }) => zipfPick(sized("material", col.distinct, () => cap([pick(V.MATERIALES), pick(V.MATERIALES)].slice(0, int(1, 2)).join(" y "))))],
  [/tecnica/, ({ col }) => zipfPick(sized("tec:" + col.letter, col.distinct, () => cap([pick(V.TECNICAS), pick(V.TECNICAS)].slice(0, int(1, 2)).join(" y "))))],
  [/estado de conservacion/, ({ col }) => zipfPick(sized("cons", col.distinct, () => pick(V.CONSERVACION) + pick(V.CONSERVACION_EXTRA)))],
  [/estado de integridad/, () => zipfPick(V.INTEGRIDAD)],
  [/detalle de conservacion/, ({ len }) => cap(prosaDeterioro(len))],
  [/tratamiento de conservacion/, ({ col }) => zipfPick(sized("trat", col.distinct, () => [pick(V.TRATAMIENTOS), pick(V.TRATAMIENTOS)].slice(0, int(1, 2)).join(" y ")))],
  [/descripcion/, ({ len }) => prosa(len)],
  [/nombre del registrador/, ({ col }) => zipfPick(sized("reg", col.distinct, persona))],
  [/nombre del fotografo/, ({ col }) => zipfPick(sized("foto", col.distinct, persona))],
  [/registro anterior/, () => fromMask(rnd() < 0.9 ? "AAA" : "AAAA")],
  [/tipo de propietario/, () => "Persona jurídica"],
  [/nombre de propietario/, ({ col }) => zipfPick(sized("prop", col.distinct, () => `Institución propietaria ${int(1, 9)}`))],
  [/direccion de propietario/, ({ col }) => zipfPick(sized("dprop", col.distinct, () => `Av. Sintética ${int(100, 9999)} - Lima`))],
  [/nombre de localizacion/, ({ col }) => zipfPick(sized("inm", col.distinct, () => `Inmueble sintético ${int(1, 9)}`))],
  [/direccion de localizacion/, ({ col }) => zipfPick(sized("dinm", col.distinct, () => `Jr. Ficticio ${int(100, 999)}. Lima`))],
  [/ubicacion en inmueble/, ({ col }) => zipfPick(sized("ubi", col.distinct, () => `Depósito ${int(1, 4)} Nivel ${String.fromCharCode(65 + int(0, 5))}${int(1, 9)}`))],
  [/observaciones/, ({ len }) => prosaObs(len)],
];
function prosaDeterioro(len: number) {
  let s = pick(V.DETERIOROS);
  while (s.length < len) s += `, ${pick(V.DETERIOROS)}`;
  return s.slice(0, len);
}
function prosaObs(len: number) {
  let s = pick(["Revisar ficha", "Pieza en exhibición", "Pendiente de fotografía", "Verificar medidas", "Ingresó con el lote anual"]);
  while (s.length < len) s += `. ${cap(pick(V.FRASES))}`;
  return s.slice(0, len);
}

const generatorFor = (c: ColumnProfile): Gen => {
  const h = norm(c.header);
  for (const [re, g] of GENERATORS) if (re.test(h)) return g;
  // Respaldo genérico: máscaras del perfil (sirve para columnas nuevas o renombradas).
  return () => fromMask(weightedMask(c.text?.masks ?? [["Aa{6}", 1]]));
};

// Medidas y fechas tienen celdas de texto "sucias" en el original: se imitan con su máscara.
const isMeasure = (c: ColumnProfile) => /\((cm|gr)\)/.test(c.header);
const textDate = (c: ColumnProfile) =>
  c.text?.masks[0]?.[0].includes("/")
    ? `${pad(int(1, 28), 2)}/${pad(int(1, 12), 2)}/${int(c.dates?.yearMin ?? 1990, c.dates?.yearMax ?? 2024)}`
    : `${pad(int(1, 28), 2)}-${pick(MESES)}-${int(c.dates?.yearMin ?? 1990, c.dates?.yearMax ?? 2024)}`;

function sampleLen(c: ColumnProfile): number {
  const hist = c.text?.lenHist;
  if (!hist) return 10;
  const total = hist.reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (let i = 0; i < hist.length; i++) {
    if ((r -= hist[i]) <= 0) {
      const lo = profile.lenBuckets[i];
      const hi = Math.min(profile.lenBuckets[i + 1] - 1, c.text!.max);
      return int(Math.max(1, lo), Math.max(lo, hi));
    }
  }
  return c.text!.p50;
}

// Columnas con tasas de llenado parecidas (±2 pp) se llenan juntas: el Excel real tiene bloques
// de columnas que vienen de la misma fuente (p. ej. el 28 % con colección, registrador y ubicación).
const cols = profile.profiles;
const fillGroup = new Map<number, number>();
{
  const sorted = [...cols].sort((a, b) => a.filled / a.rows - b.filled / b.rows);
  let g = 0;
  let prev = -1;
  for (const c of sorted) {
    const f = c.filled / c.rows;
    if (prev < 0 || f - prev > 0.02 || f > 0.95) g++;
    fillGroup.set(c.index, g);
    prev = f;
  }
}

const isCode = (c: ColumnProfile) => /inventario matp|codigo|otros codigos|inscripcion/.test(norm(c.header));
const POOLED = /autor|procedencia|tipo de bien|titulo|denominacion|^material|tecnica|estado de conservacion|tratamiento|registrador|fotografo|propietario|localizacion|ubicacion|epoca/;
const header = cols.map((c) => c.header);
const aoa: unknown[][] = [header];
const gens = cols.map(generatorFor);
for (let r = 0; r < ROWS; r++) {
  const u = new Map<number, number>();
  currentCollection = "";
  const row: unknown[] = [];
  for (const c of cols) {
    const g = fillGroup.get(c.index)!;
    if (!u.has(g)) u.set(g, rnd());
    const fill = c.filled / c.rows;
    const always = fill > 0.999;
    if (!always && u.get(g)! >= fill) {
      row.push(null);
      continue;
    }
    const t = c.types;
    const tot = Math.max(1, t.s + t.n + t.d + t.b);
    const x = rnd() * tot;
    const len = sampleLen(c);
    let v: unknown;
    if (x < t.d) v = rndDate(c);
    else if (x < t.d + t.n && !/inventario matp|^n°$/.test(norm(c.header))) {
      if (isMeasure(c)) v = Math.round(rnd() * 10 ** (c.numbers?.digits[0]?.[0] ?? 2) * 10) / 10;
      else if (/codigo de la coleccion/.test(norm(c.header))) v = int(1, 999);
      else v = gens[c.index]({ row: r, col: c, len });
      if (typeof v !== "number") v = Number(String(v).replace(/\D/g, "").slice(0, 6)) || int(1, 9999);
    } else if (c.dates && t.s) v = textDate(c);
    else if (isMeasure(c)) v = pick(["Sin medida", "Variable", `Aprox. ${int(1, 99)}`, `${int(1, 99)} cm`, `${int(1, 99)} x ${int(1, 99)}`]);
    else {
      poolCol = c;
      v = gens[c.index]({ row: r, col: c, len });
      // Solo el texto libre casi único (descripciones, observaciones) se ajusta celda a celda; los
      // vocabularios cerrados conservan su cardinalidad.
      if (typeof v === "string" && !isCode(c) && !POOLED.test(norm(c.header)) && c.distinct / Math.max(1, c.filled) > 0.5) v = fit(v, len);
    }
    // Celdas multilínea con la misma tasa que el original (los códigos generan las suyas).
    if (typeof v === "string" && c.text && !isCode(c) && rnd() < c.text.multiline / Math.max(1, t.s) && !v.includes("\n"))
      v += isMeasure(c) ? "\naprox." : `\n${pick(V.EPOCAS)}`;
    row.push(v);
  }
  aoa.push(row);
}

// ---------- Escritura ----------
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Inventario");
const written: string[] = [];
for (const f of FORMATS) {
  const file = `${OUT}.${f}`;
  XLSX.writeFile(wb, file, { bookType: f === "xls" ? "biff8" : "xlsx", compression: true });
  written.push(`${path.basename(file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KiB)`);
}

// Manifiesto para el bench: códigos que existen, variantes equivalentes y códigos que no existen.
const iCol = cols.findIndex((c) => /inventario matp/.test(norm(c.header)));
const pucpCol = cols.findIndex((c) => /codigo pucp/.test(norm(c.header)));
const codes = aoa.slice(1).map((r) => String(r[iCol]).split("\n")[0]);
const sample = <T>(xs: T[], n: number) => Array.from({ length: Math.min(n, xs.length) }, () => xs[Math.floor(rnd() * xs.length)]);
const variants = (code: string) => {
  const [p, num] = code.split("-");
  const n = Number(num);
  return [`${p}-${n}`, `${p.toLowerCase()} ${num}`, `${p}${num}`, `${p} - ${num}`, `${p}-${pad(n, 6)}`];
};
const manifest = {
  generatedAt: new Date().toISOString(),
  generator: "tools/src/synth.ts",
  seed: SEED,
  rows: ROWS,
  profile: path.relative(fromCwd("."), profileFile).replaceAll("\\", "/"),
  datasetId: `synth-${ROWS}-s${SEED}${CODE_START !== 1 ? `-c${CODE_START}` : ""}`,
  codeStart: CODE_START,
  files: written,
  codesExisting: sample(codes, 2000),
  codeVariants: sample(codes, 200).map((c) => ({ code: c, variants: variants(c) })),
  codesMissing: Array.from({ length: 200 }, () => `I-${pad(int(90000, 99999), 5)}`),
  pucpCodes: sample(aoa.slice(1).map((r) => r[pucpCol]).filter((v) => v !== null && v !== undefined).map(String), 200),
  collections: COLECCIONES,
  thesaurus,
  thesaurusRoots: RAICES,
  searchTerms: [...new Set([...sample(V.MATERIALES, 20), ...sample(V.LUGARES, 20), ...sample(V.TIPOS_BASE, 20)])],
};
fs.writeFileSync(`${OUT}.manifest.json`, JSON.stringify(manifest, null, 2));
console.log(`sintético ${ROWS} filas, semilla ${SEED}, perfil ${manifest.profile} → ${written.join(", ")}, ${path.basename(OUT)}.manifest.json`);
