import { z } from "zod";
import { Paginacion } from "./comun";

/** Filtros de la consulta de la auditoría (RNF-11). Las fechas son días, AAAA-MM-DD, y `hasta` lo incluye. */
export const FiltrosAuditoria = Paginacion.extend({
  entidad: z.string().trim().max(60).optional(),
  registroId: z.string().trim().max(100).optional(),
  usuarioId: z.string().trim().max(100).optional(),
  operacion: z.string().trim().max(60).optional(),
  desde: z.iso.date().optional(),
  hasta: z.iso.date().optional(),
});

/** Los mismos filtros, sin paginar, para descargar la auditoría (RNF-11). */
export const FiltrosExportarAuditoria = FiltrosAuditoria.omit({ pagina: true, tamano: true });

/** Un dato que cambió, como se lee: el nombre del campo y sus valores con nombres, no ids. Null: estaba vacío. */
export const LineaLegible = z.object({
  campo: z.string(),
  anterior: z.string().nullable(),
  nuevo: z.string().nullable(),
});

export const RegistroAuditoria = z.object({
  id: z.number(),
  fecha: z.string(),
  /** null: una operación del sistema, sin usuario. */
  usuario: z.string().nullable(),
  entidad: z.string(),
  registroId: z.string(),
  operacion: z.string(),
  anterior: z.record(z.string(), z.unknown()).nullable(),
  nuevo: z.record(z.string(), z.unknown()).nullable(),
  motivo: z.string().nullable(),
  loteId: z.string().nullable(),
  /** Los cambios de una pieza como se leen (RNF-11). Null en los registros de otras entidades. */
  legible: z.array(LineaLegible).nullable(),
});

export const ListadoAuditoria = z.object({
  pagina: z.number(),
  tamano: z.number(),
  total: z.number(),
  items: z.array(RegistroAuditoria),
});
