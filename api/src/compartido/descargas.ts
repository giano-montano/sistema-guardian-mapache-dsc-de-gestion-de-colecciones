// Archivos que salen en streaming: CSV por bloques y las cabeceras de descarga. Los usan `reportes` (RF-48, RF-49) y
// `auditoria` (RNF-11). Vercel corta las respuestas que no van en streaming pasados los 4,5 MB (guía §1).
import type { Context } from "hono";
import { stream } from "hono/streaming";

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
