import { z } from "zod";
import { Paginacion } from "./comun";

export const TIPOS_REPORTE = ["inventario", "estados", "ubicaciones", "incompletas"] as const;
export const FORMATOS_REPORTE = ["xlsx", "pdf"] as const;

export const TITULOS_REPORTE: Record<(typeof TIPOS_REPORTE)[number], string> = {
  inventario: "Inventario",
  estados: "Piezas por estado",
  ubicaciones: "Piezas por ubicación",
  incompletas: "Piezas con información incompleta",
};

/** Los reportes se filtran por colección, con sus subcolecciones (RF-45, RF-47). */
export const FiltroReporte = Paginacion.extend({
  coleccionId: z.coerce.number().int().positive().optional(),
});

export const DescargaReporte = z.object({
  formato: z.enum(FORMATOS_REPORTE).default("xlsx"),
  coleccionId: z.coerce.number().int().positive().optional(),
});

export const DescargaCatalogo = z.object({ formato: z.enum(["csv", "xlsx"]).default("csv") });

/** Lo que encabeza todo reporte (RF-45, RF-48): título, fecha, filtros aplicados y total. */
export const CabeceraReporte = z.object({
  titulo: z.string(),
  generadoEn: z.string(),
  filtros: z.array(z.string()),
  total: z.number(),
});

export const PiezaReporte = z.object({
  id: z.number(),
  identificadores: z.string().nullable(),
  denominacion: z.string(),
  coleccion: z.string().nullable(),
  estado: z.string().nullable(),
  ubicacion: z.string().nullable(),
});

export const ReporteInventario = CabeceraReporte.extend({
  pagina: z.number(),
  tamano: z.number(),
  piezas: z.array(PiezaReporte),
});

/** Por estado o por ubicación (RF-46): cada grupo con su subtotal. `grupo` null: sin estado o sin ubicación. */
export const ReporteAgrupado = CabeceraReporte.extend({
  grupos: z.array(z.object({ grupo: z.string().nullable(), total: z.number() })),
});

/** RF-47: la completitud por colección y cada pieza incompleta con lo que le falta. */
export const ReporteIncompletas = CabeceraReporte.extend({
  completitud: z.array(
    z.object({ coleccion: z.string().nullable(), piezas: z.number(), incompletas: z.number(), porcentaje: z.number() }),
  ),
  pagina: z.number(),
  tamano: z.number(),
  piezas: z.array(PiezaReporte.extend({ faltantes: z.array(z.string()) })),
});
