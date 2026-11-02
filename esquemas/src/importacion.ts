import { z } from "zod";
import { Paginacion } from "./comun";

// ---------------------------------------------------------------- plantillas de mapeo (RF-29)

/** A dónde va una columna: un campo de la ficha (por su clave) o un tipo de identificador. Sin destino, a origen. */
export const DestinoColumna = z.union([
  z.object({ campo: z.string().regex(/^[a-z][a-z0-9_]*$/) }),
  z.object({ identificador: z.number().int().positive() }),
]);

export const ColumnaMapeo = z.object({
  encabezado: z.string().trim().min(1).max(300),
  destino: DestinoColumna.nullable(),
});

export const PlantillaDatos = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre de la plantilla").max(120),
  descripcion: z.string().trim().max(500).nullable().default(null),
  columnas: z.array(ColumnaMapeo).max(300),
});

export const Plantilla = PlantillaDatos.extend({ id: z.number(), precargada: z.boolean(), activo: z.boolean() });

// ---------------------------------------------------------------- lotes (RF-28, RF-34 a RF-39)

export const ESTADOS_LOTE = ["mapeo", "listo", "aplicando", "aplicado", "cancelado"] as const;
export const CLASES_FILA = ["nueva", "actualizacion", "duplicado", "conflicto", "rechazada"] as const;
export const DECISIONES_FILA = ["crear", "actualizar", "descartar"] as const;

export const ETIQUETAS_CLASE: Record<(typeof CLASES_FILA)[number], string> = {
  nueva: "Nuevas",
  actualizacion: "Actualizaciones",
  duplicado: "Posibles duplicados",
  conflicto: "Conflictos",
  rechazada: "Rechazadas",
};

/** Solo Excel (RF-28). */
export const TIPOS_EXCEL = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
] as const;

export const SubidaExcel = z.object({
  tipoContenido: z.enum(TIPOS_EXCEL, "Sube un archivo Excel (.xlsx o .xls)"),
  bytes: z.number().int().positive("El archivo está vacío"),
});

export const LoteNuevo = z.object({
  /** La clave que devolvió la subida (`imports/piezas/...`). */
  clave: z.string().min(1).max(300),
  nombreArchivo: z.string().trim().min(1).max(255),
});

/** El mapeo con que se procesa: el de una plantilla o uno armado en pantalla. */
export const Procesamiento = z.object({
  plantillaId: z.number().int().positive().nullable().default(null),
  columnas: z.array(ColumnaMapeo).max(300),
});

export const Conteos = z.record(z.string(), z.number());

export const Lote = z.object({
  id: z.string(),
  nombreArchivo: z.string(),
  encabezados: z.array(z.string()),
  plantillaId: z.number().nullable(),
  plantilla: z.string().nullable(),
  columnas: z.array(ColumnaMapeo).nullable(),
  estado: z.enum(ESTADOS_LOTE),
  total: z.number(),
  conteos: Conteos,
  /** Filas que esperan una decisión (duplicados y conflictos sin decidir). */
  pendientes: z.number(),
  aplicadas: z.number(),
  creadoPor: z.string(),
  creadoEn: z.string(),
  procesadoEn: z.string().nullable(),
  aprobadoPor: z.string().nullable(),
  aprobadoEn: z.string().nullable(),
  terminadoEn: z.string().nullable(),
  /** La plantilla que coincide con los encabezados, para proponerla al mapear. */
  plantillaSugerida: z.number().nullable(),
});

export const FiltrosLotes = Paginacion;

export const ListadoLotes = z.object({
  pagina: z.number(),
  tamano: z.number(),
  total: z.number(),
  items: z.array(Lote.omit({ encabezados: true, columnas: true, plantillaSugerida: true })),
});

export const Observacion = z.object({ campo: z.string(), mensaje: z.string() });

/** Las celdas con valor de una fila, como pares [encabezado, valor] en el orden del archivo (RF-37). */
export const CeldasOrigen = z.array(z.tuple([z.string(), z.string()]));

export const Candidato = z.object({
  piezaId: z.number().nullable(),
  fila: z.number().nullable(),
  denominacion: z.string().nullable(),
  criterio: z.string(),
});

export const FilaLote = z.object({
  numero: z.number(),
  denominacion: z.string().nullable(),
  identificadores: z.array(z.string()),
  clase: z.enum(CLASES_FILA).nullable(),
  observaciones: z.array(Observacion),
  piezaId: z.number().nullable(),
  candidatos: z.array(Candidato),
  decision: z.enum(DECISIONES_FILA).nullable(),
  decisionPiezaId: z.number().nullable(),
  aplicada: z.boolean(),
  resultado: z.string().nullable(),
  resultadoPiezaId: z.number().nullable(),
});

export const FiltrosFilas = Paginacion.extend({
  clase: z.enum(CLASES_FILA).optional(),
  /** Solo las que tienen observaciones (errores o advertencias). */
  conObservaciones: z.enum(["si"]).optional(),
});

export const ListadoFilas = z.object({
  pagina: z.number(),
  tamano: z.number(),
  total: z.number(),
  items: z.array(FilaLote),
});

/** Un campo de la previsualización (RF-35): lo que tiene la pieza y lo que trae la fila. */
export const CambioCampo = z.object({
  campo: z.string(),
  actual: z.string().nullable(),
  entrante: z.string().nullable(),
});

export const DetalleFila = FilaLote.extend({
  origen: CeldasOrigen,
  cambios: z.array(CambioCampo),
});

export const DecisionFila = z
  .object({ decision: z.enum(DECISIONES_FILA), piezaId: z.number().int().positive().nullable().default(null) })
  .refine((d) => (d.decision === "actualizar") === (d.piezaId !== null), {
    message: "Para actualizar, elige la pieza; para crear o descartar, no",
    path: ["piezaId"],
  });

export const Avance = z.object({
  estado: z.enum(ESTADOS_LOTE),
  aplicadas: z.number(),
  porAplicar: z.number(),
  /** Otra llamada ya está aplicando el lote: se reintenta en unos segundos. */
  ocupado: z.boolean(),
});

export const ReporteErrores = z.object({ url: z.string(), filas: z.number() });

/** Una entrada de los datos de origen de una pieza (RF-37). */
export const DatosOrigen = z.object({
  loteId: z.string(),
  archivo: z.string(),
  fila: z.number(),
  en: z.string(),
  datos: CeldasOrigen,
});
