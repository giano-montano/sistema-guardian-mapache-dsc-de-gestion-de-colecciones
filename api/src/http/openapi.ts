// Ayudas para declarar rutas con @hono/zod-openapi: validan la entrada y publican /api/openapi.json (RNF-15).
import type { z } from "@hono/zod-openapi";
import { ErrorApi } from "@matp/esquemas";

/** Cuerpo JSON de un request o de una respuesta. */
export const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });

const DESCRIPCIONES = {
  400: "Datos inválidos",
  401: "Sin sesión",
  403: "Sin permiso",
  404: "No existe o no tienes acceso",
  409: "Conflicto con el estado actual",
  422: "No cumple una regla de negocio",
  503: "Un servicio externo no está configurado o no responde",
} as const;

/** Documenta las respuestas de error de una ruta (todas con el mismo cuerpo, ErrorApi). */
export function respuestasDeError(...codigos: (keyof typeof DESCRIPCIONES)[]) {
  return Object.fromEntries(codigos.map((c) => [c, { description: DESCRIPCIONES[c], ...json(ErrorApi) }]));
}
