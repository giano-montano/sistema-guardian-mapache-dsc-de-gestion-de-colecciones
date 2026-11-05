// Componente `reportes`: los archivos (RF-48, RF-49). Excel con SheetJS y PDF con pdfkit (carga diferida: importarlo
// cuesta ~2 s y solo se usa aquí, lab E8). El CSV y las descargas en streaming están en `compartido/descargas.ts`: Vercel
// corta las respuestas que no lo son pasados los 4,5 MB, y el Excel de 20 000 piezas ronda ese tamaño (guía §1).
import * as XLSX from "xlsx";

export interface Cabecera {
  titulo: string;
  generadoEn: string;
  filtros: string[];
  total: number;
}

/** Un gráfico de barras horizontales: una barra por grupo (una sola serie). */
export interface Grafico {
  titulo: string;
  barras: { etiqueta: string; valor: number }[];
  /** El tope de la escala; sin él, la barra más larga. Para porcentajes, 100. */
  maximo?: number;
  sufijo?: string;
}

/** Un reporte para un archivo: su cabecera, sus cifras, un gráfico y una o más secciones (una por grupo). */
export interface Documento {
  cabecera: Cabecera;
  /** Las cifras del alcance, como [etiqueta, valor]. */
  cifras?: [string, string][];
  grafico?: Grafico;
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

/** El reporte en una hoja: la cabecera y las cifras arriba, y cada sección con su título y sus columnas. */
export function aExcel(d: Documento): Uint8Array<ArrayBuffer> {
  const filas: (string | number)[][] = lineasCabecera(d.cabecera).map((l) => [l]);
  if (d.cifras?.length) filas.push([], ...d.cifras);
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

// ---------------------------------------------------------------- PDF

/** Los colores del tema de la SPA (pino y ocre), en hex para pdfkit. */
const COLOR = {
  tinta: "#1b2622",
  secundario: "#5b6763",
  pino: "#245a51",
  pinoClaro: "#e4eeea",
  alterna: "#f6f7f5",
  borde: "#dce1de",
};
const RELLENO = 4;
const CUERPO = 8;

type Pdf = PDFKit.PDFDocument;

/** Las fuentes estándar del PDF no tienen «›» (rutas de colección y ubicación): se reemplaza. */
const limpio = (s: string) => s.replaceAll("›", ">");

const anchoUtil = (doc: Pdf) => doc.page.width - doc.page.margins.left - doc.page.margins.right;

/** Si lo que sigue no cabe en la página, empieza otra. */
function asegurar(doc: Pdf, alto: number) {
  if (doc.y + alto > doc.page.height - doc.page.margins.bottom) doc.addPage();
}

/** Las cifras del alcance en una fila de recuadros. */
function cifras(doc: Pdf, lista: [string, string][]) {
  const x0 = doc.page.margins.left;
  const separacion = 8;
  const w = (anchoUtil(doc) - separacion * (lista.length - 1)) / lista.length;
  const alto = 40;
  asegurar(doc, alto);
  const y = doc.y;
  lista.forEach(([etiqueta, valor], i) => {
    const x = x0 + i * (w + separacion);
    doc.roundedRect(x, y, w, alto, 4).lineWidth(0.75).strokeColor(COLOR.borde).stroke();
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(COLOR.secundario)
      .text(recortar(doc, limpio(etiqueta), w - 16), x + 8, y + 7, { lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor(COLOR.tinta)
      .text(valor, x + 8, y + 18, { width: w - 16, lineBreak: false });
  });
  doc.x = x0;
  doc.y = y + alto + 14;
}

/** El texto recortado con «…» hasta caber en `ancho` (con lineBreak:false, pdfkit no recorta solo). */
function recortar(doc: Pdf, texto: string, ancho: number) {
  if (doc.widthOfString(texto) <= ancho) return texto;
  let s = texto;
  while (s.length > 1 && doc.widthOfString(`${s}…`) > ancho) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Barras horizontales de un solo tono, con la etiqueta a la izquierda y el valor al final de cada barra. */
function grafico(doc: Pdf, g: Grafico) {
  const x0 = doc.page.margins.left;
  const ancho = anchoUtil(doc);
  const alturaFila = 16;
  asegurar(doc, 20 + alturaFila * Math.min(g.barras.length, 4));
  doc.font("Helvetica-Bold").fontSize(11).fillColor(COLOR.tinta).text(limpio(g.titulo), x0, doc.y);
  doc.moveDown(0.4);
  const anchoEtiqueta = Math.min(180, ancho * 0.35);
  const anchoBarras = ancho - anchoEtiqueta - 48;
  const maximo = g.maximo ?? Math.max(1, ...g.barras.map((b) => b.valor));
  for (const b of g.barras) {
    asegurar(doc, alturaFila);
    const y = doc.y;
    doc
      .font("Helvetica")
      .fontSize(CUERPO)
      .fillColor(COLOR.tinta)
      .text(recortar(doc, limpio(b.etiqueta), anchoEtiqueta - 8), x0, y + 3, { lineBreak: false });
    const largo = Math.max(2, (anchoBarras * b.valor) / maximo);
    doc.roundedRect(x0 + anchoEtiqueta, y + 2, largo, 11, 2).fill(COLOR.pino);
    doc
      .fillColor(COLOR.secundario)
      .text(`${b.valor.toLocaleString("es-PE")}${g.sufijo ?? ""}`, x0 + anchoEtiqueta + largo + 5, y + 3, {
        lineBreak: false,
      });
    doc.x = x0;
    doc.y = y + alturaFila;
  }
  doc.moveDown(1);
}

/**
 * Una tabla de verdad: el ancho de cada columna sale de lo que contiene, el encabezado se repite en cada página, las
 * filas alternan fondo y los números van a la derecha. Una celda que no cabe en su ancho pasa a otra línea.
 */
function tabla(doc: Pdf, columnas: string[], filas: string[][]) {
  const x0 = doc.page.margins.left;
  const ancho = anchoUtil(doc);
  const muestra = filas.slice(0, 300);
  const pesos = columnas.map((c, i) => {
    const largos = muestra.map((f) => (f[i] ?? "").length);
    const promedio = largos.length ? largos.reduce((a, b) => a + b, 0) / largos.length : 0;
    return Math.max(c.length * 0.8, Math.min(40, promedio), 5);
  });
  const suma = pesos.reduce((a, b) => a + b, 0);
  const anchos = pesos.map((p) => (ancho * p) / suma);
  const numerica = columnas.map(
    (_, i) => muestra.length > 0 && muestra.every((f) => /^-?[\d.,]+( ?%)?$/.test(f[i] ?? "")),
  );

  const altoDe = (textos: string[], fuente: string) => {
    doc.font(fuente).fontSize(CUERPO);
    const altos = textos.map((t, i) => doc.heightOfString(t, { width: anchos[i]! - 2 * RELLENO, lineGap: 1 }));
    return Math.max(...altos) + 2 * RELLENO;
  };
  const escribir = (textos: string[], y: number, fuente: string, color: string) => {
    doc.font(fuente).fontSize(CUERPO).fillColor(color);
    let x = x0;
    textos.forEach((t, i) => {
      doc.text(t, x + RELLENO, y + RELLENO, {
        width: anchos[i]! - 2 * RELLENO,
        align: numerica[i] ? "right" : "left",
        lineGap: 1,
      });
      x += anchos[i]!;
    });
  };
  const encabezado = () => {
    const textos = columnas.map(limpio);
    const alto = altoDe(textos, "Helvetica-Bold");
    const y = doc.y;
    doc.rect(x0, y, ancho, alto).fill(COLOR.pinoClaro);
    escribir(textos, y, "Helvetica-Bold", COLOR.pino);
    doc.y = y + alto;
  };

  asegurar(doc, 40);
  encabezado();
  filas.forEach((f, n) => {
    const textos = columnas.map((_, i) => limpio(f[i] || "—"));
    const alto = altoDe(textos, "Helvetica");
    if (doc.y + alto > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      encabezado();
    }
    const y = doc.y;
    if (n % 2 === 1) doc.rect(x0, y, ancho, alto).fill(COLOR.alterna);
    escribir(textos, y, "Helvetica", COLOR.tinta);
    doc
      .moveTo(x0, y + alto)
      .lineTo(x0 + ancho, y + alto)
      .lineWidth(0.5)
      .strokeColor(COLOR.borde)
      .stroke();
    doc.y = y + alto;
  });
  if (!filas.length)
    doc
      .font("Helvetica")
      .fontSize(CUERPO)
      .fillColor(COLOR.secundario)
      .text("Sin piezas.", x0 + RELLENO, doc.y + RELLENO);
  doc.x = x0;
  doc.moveDown(1.2);
}

/**
 * El reporte en PDF A4, con el logo de la institución si es PNG o JPEG (pdfkit no lee WebP): cabecera, cifras, gráfico
 * y cada sección como tabla. Horizontal si alguna tabla tiene seis columnas o más. Cada página lleva su número.
 */
export async function aPdf(
  d: Documento,
  institucion: string,
  logo: Uint8Array | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const { default: PDFDocument } = await import("pdfkit");
  const horizontal = d.secciones.some((s) => s.columnas.length >= 6);
  const doc = new PDFDocument({
    size: "A4",
    layout: horizontal ? "landscape" : "portrait",
    margins: { top: 40, left: 40, right: 40, bottom: 48 },
    bufferPages: true,
    info: { Title: d.cabecera.titulo, Author: institucion },
  });
  const partes: Buffer[] = [];
  doc.on("data", (b: Buffer) => partes.push(b));
  const fin = new Promise<void>((resolver, rechazar) => {
    doc.on("end", resolver);
    doc.on("error", rechazar);
  });

  if (logo) {
    try {
      doc.image(Buffer.from(logo), { fit: [120, 44] });
      doc.moveDown(0.5);
    } catch {
      // Un logo que pdfkit no puede leer no impide el reporte.
    }
  }
  const [titulo, ...resto] = lineasCabecera(d.cabecera);
  doc.font("Helvetica").fontSize(9).fillColor(COLOR.secundario).text(limpio(institucion));
  doc.font("Helvetica-Bold").fontSize(18).fillColor(COLOR.tinta).text(limpio(titulo!));
  doc.moveDown(0.2);
  doc.font("Helvetica").fontSize(8.5).fillColor(COLOR.secundario);
  for (const l of resto) doc.text(limpio(l));
  doc.moveDown(1);

  if (d.cifras?.length) cifras(doc, d.cifras);
  if (d.grafico?.barras.length) grafico(doc, d.grafico);
  for (const s of d.secciones) {
    if (s.titulo) {
      asegurar(doc, 60);
      doc.font("Helvetica-Bold").fontSize(11).fillColor(COLOR.tinta).text(limpio(s.titulo));
      doc.moveDown(0.3);
    }
    tabla(doc, s.columnas, s.filas);
  }

  // El número de cada página, al pie: las páginas quedaron en memoria (bufferPages) para escribirlo al final.
  const paginas = doc.bufferedPageRange();
  for (let i = 0; i < paginas.count; i++) {
    doc.switchToPage(paginas.start + i);
    const inferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(COLOR.secundario)
      .text(
        `${limpio(d.cabecera.titulo)} · Página ${i + 1} de ${paginas.count}`,
        doc.page.margins.left,
        doc.page.height - 30,
        {
          width: anchoUtil(doc),
          align: "right",
          lineBreak: false,
        },
      );
    doc.page.margins.bottom = inferior;
  }
  doc.end();
  await fin;
  return new Uint8Array(Buffer.concat(partes));
}
