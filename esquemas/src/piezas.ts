// PROTOTIPO DE ARQUITECTURA: la ficha tiene solo denominación, descripción e identificadores. Los demás campos
// (RF-01) llegan con el catálogo de campos (RF-54) y se validan contra él (RF-12).
import { z } from "zod";
import { Paginacion } from "./comun";

export const IdentificadorNuevo = z.object({
  tipoId: z.number().int().positive("Elige el tipo"),
  valor: z.string().trim().min(1, "Escribe el código").max(100),
});

export const PiezaNueva = z.object({
  denominacion: z.string().trim().min(1, "La denominación es obligatoria").max(500),
  descripcion: z.string().trim().max(5000).optional(),
  identificadores: z.array(IdentificadorNuevo).max(20),
});

export const PiezaCambios = z
  .object({
    denominacion: z.string().trim().min(1, "La denominación es obligatoria").max(500),
    descripcion: z.string().trim().max(5000),
  })
  .partial()
  .refine((c) => c.denominacion !== undefined || c.descripcion !== undefined, "No hay cambios");

export const Baja = z.object({ motivo: z.string().trim().min(3, "Escribe el motivo").max(1000) });

export const Identificador = z.object({
  id: z.number(),
  tipo: z.string(),
  valorOriginal: z.string(),
  valorNormalizado: z.string(),
});

export const FichaPieza = z.object({
  id: z.number(),
  denominacion: z.string(),
  descripcion: z.string().nullable(),
  identificadores: z.array(Identificador),
  creadoPor: z.string(),
  creadoEn: z.string(),
  modificadoPor: z.string(),
  modificadoEn: z.string(),
  bajaEn: z.string().nullable(),
  bajaMotivo: z.string().nullable(),
});

export const FiltrosPiezas = Paginacion.extend({
  /** Código en cualquier formato: se compara normalizado (RF-41). */
  codigo: z.string().trim().max(100).optional(),
  /** Texto libre sobre la denominación y la descripción (RF-42). */
  texto: z.string().trim().max(200).optional(),
  /** Las dadas de baja solo las ve quien puede restaurarlas (RF-13). */
  estado: z.enum(["activas", "bajas"]).default("activas"),
});

export const PiezaListada = z.object({
  id: z.number(),
  denominacion: z.string(),
  identificadores: z.array(z.object({ tipo: z.string(), valor: z.string() })),
  bajaEn: z.string().nullable(),
});

export const ListadoPiezas = z.object({
  pagina: z.number(),
  tamano: z.number(),
  total: z.number(),
  items: z.array(PiezaListada),
});

export const PiezaCreada = z.object({ id: z.number() });
