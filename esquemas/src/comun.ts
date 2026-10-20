import { z } from "zod";

export const ErrorApi = z.object({
  error: z.string(),
  detalles: z.array(z.object({ campo: z.string(), mensaje: z.string() })).optional(),
});

/** Un id numérico en la ruta (`/piezas/:id`). */
export const IdEnRuta = z.object({ id: z.coerce.number().int().positive() });

export const Paginacion = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  tamano: z.coerce.number().int().min(1).max(100).default(25),
});

export const Ok = z.object({ ok: z.literal(true) });
