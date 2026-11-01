// Lectura de hojas de cálculo (Excel o CSV) fuera del hilo principal (guía §1). La usan la importación de tesauros
// (RF-17) y, cuando llegue, la de piezas (RF-28). El trabajo lo hace `leer-hoja.mjs` en un worker_thread.
import { Worker } from "node:worker_threads";
import { ErrorDeNegocio } from "../http/errores";

/** Corta un archivo que tarda demasiado: el request no puede pasar de los 300 s de Vercel (guía §1). */
const LIMITE_MS = 60_000;

/** Las filas de la primera hoja, cada celda como texto. Un archivo que no se puede leer da 422. */
export function leerHoja(bytes: Uint8Array): Promise<string[][]> {
  return new Promise((resolver, rechazar) => {
    // En el bundle de la Lambda, leer-hoja.mjs queda al lado de index.mjs (build.mjs); en local, al lado de este archivo.
    const hilo = new Worker(new URL("./leer-hoja.mjs", import.meta.url), { workerData: { bytes } });
    const corte = setTimeout(() => {
      void hilo.terminate();
      rechazar(new ErrorDeNegocio(422, "El archivo tardó demasiado en leerse: divídelo en partes más chicas"));
    }, LIMITE_MS);
    const terminar = () => clearTimeout(corte);
    hilo.once("message", (m: { filas?: string[][]; error?: string }) => {
      terminar();
      if (m.filas) resolver(m.filas);
      else
        rechazar(
          new ErrorDeNegocio(422, `No se pudo leer el archivo como Excel o CSV: ${m.error ?? "formato desconocido"}`),
        );
      void hilo.terminate();
    });
    hilo.once("error", (e) => {
      terminar();
      rechazar(e);
    });
    // Si el hilo muere sin responder (por ejemplo, sin memoria), se avisa de inmediato, no al vencer el plazo.
    hilo.once("exit", (codigo) => {
      terminar();
      rechazar(new ErrorDeNegocio(422, `No se pudo leer el archivo: la lectura se detuvo (código ${codigo})`));
    });
  });
}
