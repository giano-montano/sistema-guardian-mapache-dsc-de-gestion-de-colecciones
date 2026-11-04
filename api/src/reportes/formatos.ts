// Componente `reportes`: los archivos (RF-48, RF-49). Excel con SheetJS, PDF con pdfkit (carga diferida: importarlo
// cuesta ~2 s y solo se usa aquí, lab E8) y CSV por bloques. Todo sale en streaming: Vercel corta las respuestas que no
// lo son pasados los 4,5 MB, y el Excel de 20 000 piezas ronda ese tamaño (guía §1).
import type { Context } from "hono";
import { stream } from "hono/streaming";
import * as XLSX from "xlsx";

export interface Cabecera {
  titulo: string;
  generadoEn: string;
  filtros: string[];
  total: number;
}

/** Un reporte para un archivo: su cabecera y una o más secciones (una por grupo en los agrupados). */
export interface Documento {
  cabecera: Cabecera;
  secciones: { titulo?: string; columnas: string[]; filas: string[][] }[];
}

const fechaLegible = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", { dateStyle: "long", timeStyle: "short", timeZone: "America/Lima" });

const lineasCabecera = (c: Cabecera) => [
  c.titulo,
  `Generado: ${fechaLegible(c.generadoEn)}`,
  `Filtros: ${c.filtros.join("; ")}`,
  `Total: ${c.total.toLocaleString("es-PE")} piezas`,
];

/** El reporte en una hoja: la cabecera arriba y cada sección con su título y sus columnas. */
export function aExcel(d: Documento): Uint8Array<ArrayBuffer> {
  const filas: (string | number)[][] = lineasCabecera(d.cabecera).map((l) => [l]);
  for (const s of d.secciones) {
    filas.push([]);
    if (s.titulo) filas.push([s.titulo]);
    filas.push(s.columnas, ...s.filas);
  }
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), "Reporte");
  return new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer);
}

/** Una tabla de filas completas (la exportación del catálogo o de una búsqueda) en una hoja. */
export function tablaAExcel(columnas: string[], filas: string[][], hoja = "Piezas"): Uint8Array<ArrayBuffer> {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([columnas, ...filas]), hoja);
  return new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer);
}

/**
 * El reporte en PDF A4, con el logo de la institución si es PNG o JPEG (pdfkit no lee WebP). Las fuentes estándar del
 * PDF cubren el español; los caracteres que no tienen («›» de las rutas) se reemplazan.
 */
export async function aPdf(
  d: Documento,
  institucion: string,
  logo: Uint8Array | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: d.cabecera.titulo, Author: institucion } });
  const partes: Buffer[] = [];
  doc.on("data", (b: Buffer) => partes.push(b));
  const fin = new Promise<void>((resolver, rechazar) => {
    doc.on("end", resolver);
    doc.on("error", rechazar);
  });
  const limpio = (s: string) => s.replaceAll("›", ">").replaceAll("·", "-");

  if (logo) {
    try {
      doc.image(Buffer.from(logo), { fit: [120, 50] });
      doc.moveDown(0.5);
    } catch {
      // Un logo que pdfkit no puede leer no impide el reporte.
    }
  }
  doc.fontSize(9).fillColor("#555").text(limpio(institucion));
  const [titulo, ...resto] = lineasCabecera(d.cabecera);
  doc.fontSize(16).fillColor("#000").text(limpio(titulo!));
  doc.fontSize(9).fillColor("#333");
  for (const l of resto) doc.text(limpio(l));
  for (const s of d.secciones) {
    doc.moveDown();
    if (s.titulo) doc.fontSize(12).fillColor("#000").text(limpio(s.titulo));
    doc
      .fontSize(8)
      .fillColor("#555")
      .text(limpio(s.columnas.join(" | ")));
    doc.fillColor("#000");
    for (const f of s.filas) doc.text(limpio(f.map((v) => v || "—").join(" | ")));
  }
  doc.end();
  await fin;
  return new Uint8Array(Buffer.concat(partes));
}

/**
 * Un valor que empieza con =, +, - o @ Excel lo toma como fórmula al abrir el CSV: se antepone un apóstrofo para que
 * quede como texto (inyección de fórmulas).
 */
const csvCampo = (valor: string) => {
  const v = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[";\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
};

/**
 * CSV con «;» y BOM, para que Excel en español lo abra en columnas y con tildes. Sale por bloques: la memoria no
 * depende de la cantidad de piezas.
 */
export async function* aCsv(columnas: string[], bloques: AsyncIterable<string[][]>) {
  yield "\uFEFF" + columnas.map(csvCampo).join(";") + "\r\n";
  for await (const filas of bloques) yield filas.map((f) => f.map(csvCampo).join(";")).join("\r\n") + "\r\n";
}

export const TIPO = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
} as const;

function cabecerasDeDescarga(c: Context, tipo: string, nombre: string) {
  c.header("content-type", tipo);
  c.header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`);
  c.header("cache-control", "no-store");
}

/** Un archivo ya armado, en trozos de 64 KB. */
export function descargar(c: Context, bytes: Uint8Array, tipo: string, nombre: string) {
  cabecerasDeDescarga(c, tipo, nombre);
  return stream(c, async (s) => {
    for (let i = 0; i < bytes.length; i += 65_536) await s.write(bytes.subarray(i, i + 65_536));
  });
}

/** Un archivo que se va generando (el CSV del catálogo). */
export function descargarPorPartes(c: Context, partes: AsyncIterable<string>, tipo: string, nombre: string) {
  cabecerasDeDescarga(c, tipo, nombre);
  return stream(
    c,
    async (s) => {
      for await (const parte of partes) await s.write(parte);
    },
    // La respuesta ya salió como 200: si algo falla a mitad, el archivo termina con una marca visible para que nadie
    // tome por completo un respaldo cortado (RF-49).
    async (e, s) => {
      console.error(JSON.stringify({ nivel: "error", msg: "exportación cortada", archivo: nombre, err: e.message }));
      await s.write("\r\n### EXPORTACIÓN INCOMPLETA: el archivo se cortó por un error. Vuelve a descargarlo.\r\n");
    },
  );
}
