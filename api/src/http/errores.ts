import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

/**
 * Un error que el usuario puede corregir. Se lanza desde cualquier componente y `http` lo convierte en JSON.
 * `detalles` señala cada campo con su problema, para que el formulario lo marque (RF-12).
 */
export class ErrorDeNegocio extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 422 | 503,
    mensaje: string,
    readonly detalles?: { campo: string; mensaje: string }[],
  ) {
    super(mensaje);
  }
}

export function manejarError(err: Error, c: Context) {
  if (err instanceof ErrorDeNegocio)
    return c.json(err.detalles ? { error: err.message, detalles: err.detalles } : { error: err.message }, err.status);
  if (err instanceof HTTPException) return err.getResponse();
  console.error(
    JSON.stringify({ nivel: "error", msg: err.message, ruta: c.req.path, stack: err.stack?.split("\n").slice(0, 5) }),
  );
  return c.json({ error: "Error interno. Si se repite, avisa al equipo." }, 500);
}
