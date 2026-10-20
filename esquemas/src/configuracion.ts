import { z } from "zod";

export const TipoIdentificador = z.object({
  id: z.number(),
  nombre: z.string(),
  unico: z.boolean(),
  inmutable: z.boolean(),
});
