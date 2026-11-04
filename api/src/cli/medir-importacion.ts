// pnpm --filter @matp/api medir-importacion: mide la importación de un inventario SINTÉTICO de 20 000 filas (RNF-05,
// RNF-18) con los encabezados del perfil público del lab, en una BD aparte (matp_importacion). Cada paso que corre en
// un request (crear el lote, procesarlo, cada llamada de aplicar) tiene que quedar muy por debajo de los 300 s de
// Vercel (guía §1); si alguno pasa, termina con error. Opcional: --filas=N (20 000 por omisión).
import "../compartido/cargar-env";
import * as XLSX from "xlsx";
import { bdDeMedicion } from "./bd-medicion";

const LIMITE_MS = 300_000;
const filas = Number(process.argv.find((a) => a.startsWith("--filas="))?.split("=")[1] ?? 20_000);
if (!Number.isInteger(filas) || filas < 100) throw new Error("--filas tiene que ser un entero de 100 o más");

// La configuración se lee al importar: la BD de medición se fija antes de cargar los servicios.
process.env.DATABASE_URL = await bdDeMedicion("matp_importacion", "medir-importacion");
const { pool, transaccion } = await import("../compartido/db");
const { leerHoja } = await import("../compartido/hoja");
const { crearLote, procesarLote } = await import("../importacion/lotes");
const { aplicarBloques } = await import("../importacion/aplicar");

const ENCABEZADOS = [
  "N°",
  "N° Inventario MATP (I)",
  "Otros códigos",
  "Título / Denominación",
  "Autor / Atribuido / Firmado",
  "Material",
  "Alto (cm)",
  "Ancho (cm)",
  "Fecha de ingreso a la colección",
  "Descripción del bien",
  "Estado de conservación (bueno, regular, malo)",
  "Nombre del registrador",
];
const OBJETOS = ["Máscara", "Retablo", "Mate burilado", "Cerámica", "Textil", "Toro", "Cruz"];
const MATERIALES = ["madera", "arcilla", "lana", "calabaza", "yeso", "plata"];

/** Un Excel en memoria, leído con el mismo worker_thread que la API. */
async function hoja(desde: number) {
  const datos = Array.from({ length: filas }, (_, i) => {
    const n = desde + i;
    return [
      String(i + 1),
      `I-${String(n).padStart(5, "0")}`,
      `COL ${n % 900} / ${1000 + (n % 8000)}`,
      `${OBJETOS[n % OBJETOS.length]} sintético ${n}`,
      `Autor ${n % 300}`,
      `${MATERIALES[n % MATERIALES.length]}, pan de oro`,
      String(10 + (n % 90)),
      String(5 + (n % 40)),
      `${1 + (n % 28)}-ene.-${1950 + (n % 70)}`,
      `Descripción sintética de la pieza ${n}`,
      n % 3 ? "Bueno" : "Regular",
      "Registrador inventado",
    ];
  });
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADOS, ...datos]), "Inventario");
  return leerHoja(new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer));
}

const medidas: [string, number][] = [];
async function medir<T>(paso: string, fn: () => Promise<T>) {
  const inicio = performance.now();
  const r = await fn();
  medidas.push([paso, performance.now() - inicio]);
  console.log(`  ${paso}: ${((performance.now() - inicio) / 1000).toFixed(1)} s`);
  return r;
}

try {
  await pool.query(`insert into "user" (id, name, email, "emailVerified", username)
                    values ('medicion', 'Medición', 'medicion@localhost', true, 'medicion')`);
  const { rows } = await pool.query<{ id: number; columnas: never[] }>(
    `select id::int, columnas from plantilla_mapeo where nombre = 'Inventario MATP'`,
  );
  const plantilla = { plantillaId: rows[0]!.id, columnas: rows[0]!.columnas };

  // 1. Un inventario nuevo: todas las filas crean piezas.
  const leidas = await medir("Leer el Excel (worker_thread)", () => hoja(1));
  const lote = await medir("Crear el lote", () =>
    transaccion((tx) => crearLote(tx, leidas, "imports/piezas/medicion.xlsx", "medicion.xlsx", "medicion")),
  );
  const conteos = await medir("Procesar y clasificar", () =>
    transaccion((tx) => procesarLote(tx, lote, plantilla, "medicion")),
  );
  await pool.query(
    `update lote_importacion set estado = 'aplicando', aprobado_por = 'medicion', aprobado_en = now() where id = $1`,
    [lote],
  );
  let llamadas = 0;
  const inicioAplicar = performance.now();
  for (;;) {
    const a = await medir(`Aplicar, llamada ${++llamadas}`, () => aplicarBloques(lote, "medicion"));
    if (a.estado !== "aplicando") break;
  }
  const totalAplicar = performance.now() - inicioAplicar;

  // 2. El mismo inventario otra vez: ahora cada fila se reconcilia contra 20 000 piezas existentes (RF-32).
  const otra = await hoja(1);
  const segundo = await transaccion((tx) =>
    crearLote(tx, otra, "imports/piezas/medicion2.xlsx", "medicion2.xlsx", "medicion"),
  );
  const conteos2 = await medir("Procesar y clasificar contra el catálogo", () =>
    transaccion((tx) => procesarLote(tx, segundo, plantilla, "medicion")),
  );

  console.log(`\nImportación de ${filas.toLocaleString("es-PE")} filas sintéticas:\n`);
  console.log("| Paso | Tiempo (s) |\n|---|---:|");
  const pasos = medidas.filter(([p]) => !p.startsWith("Aplicar,"));
  const aplicar = medidas.filter(([p]) => p.startsWith("Aplicar,"));
  for (const [p, ms] of pasos) console.log(`| ${p} | ${(ms / 1000).toFixed(1)} |`);
  console.log(
    `| Aplicar: ${aplicar.length} llamadas, la más larga | ${(Math.max(...aplicar.map(([, ms]) => ms)) / 1000).toFixed(1)} |`,
  );
  console.log(`| Aplicar: total | ${(totalAplicar / 1000).toFixed(1)} |`);
  console.log(`\nPrimer lote: ${JSON.stringify(conteos)}. Segundo: ${JSON.stringify(conteos2)}.`);
  const pasa = medidas.every(([, ms]) => ms < LIMITE_MS);
  console.log(
    pasa ? "\nCada request queda por debajo de 300 s." : "\nAlgún paso pasa de 300 s: no cabe en un request.",
  );
  process.exitCode = pasa ? 0 : 1;
} finally {
  await pool.end();
}
