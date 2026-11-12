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

/**
 * Las cifras del alcance del reporte, para leerlo de un vistazo. Null: el rol no ve ese campo (RF-57), así que tampoco
 * cuántas piezas no lo tienen.
 */
export const ResumenReporte = z.object({
  piezas: z.number(),
  incompletas: z.number(),
  sinColeccion: z.number().nullable(),
  sinEstado: z.number().nullable(),
  sinUbicacion: z.number().nullable(),
});

/** Lo que encabeza todo reporte (RF-45, RF-48): título, fecha, filtros aplicados, total y las cifras del alcance. */
export const CabeceraReporte = z.object({
  titulo: z.string(),
  generadoEn: z.string(),
  filtros: z.array(z.string()),
  total: z.number(),
  resumen: ResumenReporte,
});

/**
 * Los grupos más grandes y el resto sumado en «Otros», para que un gráfico no tenga decenas de barras. Mantiene el orden
 * de mayor a menor.
 */
export function principalesYResto<T extends { etiqueta: string; valor: number }>(grupos: T[], cuantos = 12) {
  const ordenados = [...grupos].sort((a, b) => b.valor - a.valor);
  if (ordenados.length <= cuantos) return ordenados.map(({ etiqueta, valor }) => ({ etiqueta, valor }));
  const resto = ordenados.slice(cuantos - 1).reduce((n, g) => n + g.valor, 0);
  return [
    ...ordenados.slice(0, cuantos - 1).map(({ etiqueta, valor }) => ({ etiqueta, valor })),
    { etiqueta: `Otros (${ordenados.length - cuantos + 1})`, valor: resto },
  ];
}

export const PiezaReporte = z.object({
  id: z.number(),
  identificadores: z.string().nullable(),
  denominacion: z.string(),
  coleccion: z.string().nullable(),
  estado: z.string().nullable(),
  ubicacion: z.string().nullable(),
});

export const ReporteInventario = CabeceraReporte.extend({
  /** Cuántas piezas tiene cada colección, de mayor a menor. Null si el rol no ve la colección. */
  porColeccion: z.array(z.object({ coleccion: z.string().nullable(), total: z.number() })).nullable(),
  pagina: z.number(),
  tamano: z.number(),
  piezas: z.array(PiezaReporte),
});

/** Por estado o por ubicación (RF-46): cada grupo con su subtotal. `grupo` null: sin estado o sin ubicación. */
export const ReporteAgrupado = CabeceraReporte.extend({
  /** `id`: el del estado o la ubicación, para listar las piezas del grupo. Null: las piezas sin ese dato. */
  grupos: z.array(z.object({ id: z.number().nullable(), grupo: z.string().nullable(), total: z.number() })),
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
