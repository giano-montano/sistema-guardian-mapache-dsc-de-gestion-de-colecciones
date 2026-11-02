// Hilo que lee la primera hoja de un Excel (.xlsx, .xls) o un CSV con SheetJS y devuelve sus filas como texto. Corre
// en un worker_thread porque el parseo bloquea el event loop (guía §1; evidencia del lab, anexo A): así las búsquedas de
// los demás usuarios no esperan. Está en JavaScript para que el mismo archivo corra en local, en las pruebas y en el
// bundle de la Lambda (build.mjs lo empaqueta como entrada aparte), sin transpilar TypeScript dentro del hilo.
import { parentPort, workerData } from "node:worker_threads";
import * as XLSX from "xlsx";

/** .xlsx es un zip (empieza con «PK») y .xls, un documento OLE (D0 CF 11 E0). Lo demás se lee como CSV. */
function esExcel(bytes) {
  return (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11);
}

try {
  /** @type {Uint8Array} */
  const bytes = workerData.bytes;
  // El CSV se decodifica como UTF-8 aquí: SheetJS, sin sus tablas de páginas de código, lo leería como Latin-1.
  // Las fechas se leen en UTC y salen como AAAA-MM-DD: el texto con el formato de la celda («2/27/98») es ambiguo.
  const libro = esExcel(bytes)
    ? XLSX.read(bytes, { type: "array", dense: true, cellDates: true, UTC: true })
    : XLSX.read(new TextDecoder("utf-8").decode(bytes), { type: "string", dense: true });
  const hoja = libro.Sheets[libro.SheetNames[0]];
  for (const fila of hoja?.["!data"] ?? [])
    for (const celda of fila ?? [])
      if (celda?.t === "d" && celda.v instanceof Date) celda.w = celda.v.toISOString().slice(0, 10);
  const filas = hoja ? XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, defval: "", blankrows: false }) : [];
  parentPort.postMessage({ filas: filas.map((fila) => fila.map((celda) => String(celda))) });
} catch (e) {
  parentPort.postMessage({ error: e instanceof Error ? e.message : String(e) });
}
