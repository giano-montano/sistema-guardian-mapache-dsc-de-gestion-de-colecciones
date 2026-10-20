// Cliente tipado de la API (D-28): las rutas, los parámetros y las respuestas salen de los tipos de la API, así que
// un cambio de contrato rompe la compilación de la SPA en el CI. La API está en el mismo origen (D-13).
import type { AppType } from "@matp/api/tipos";
import { DetailedError, hc, parseResponse, type ClientResponse } from "hono/client";

export const api = hc<AppType>("/").api;

export class ErrorDeApi extends Error {
  constructor(
    readonly status: number,
    mensaje: string,
    readonly detalles: { campo: string; mensaje: string }[] = [],
  ) {
    super(mensaje);
  }
}

/** Devuelve el cuerpo de una respuesta exitosa o lanza ErrorDeApi con el mensaje que mandó la API. */
export async function leer<T extends ClientResponse<unknown>>(respuesta: T | Promise<T>) {
  try {
    return await parseResponse(respuesta);
  } catch (e) {
    if (!(e instanceof DetailedError)) throw e;
    const cuerpo = (e.detail as { data?: { error?: string; detalles?: ErrorDeApi["detalles"] } } | undefined)?.data;
    throw new ErrorDeApi(
      Number(e.statusCode ?? 0),
      cuerpo?.error ?? "No se pudo completar la operación",
      cuerpo?.detalles,
    );
  }
}
