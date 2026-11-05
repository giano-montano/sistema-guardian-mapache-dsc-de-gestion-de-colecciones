// Componente `vocabularios` (RF-15, RF-16, RF-18 a RF-21): tesauros, términos, diccionarios y normalización.
import { z } from "zod";

const nombre = (mensaje: string) => z.string().trim().min(1, mensaje).max(200);
const opcional = (max: number) => z.string().trim().max(max).optional();

// ---------------------------------------------------------------- tesauros (RF-15)

export const FUENTES_TESAURO = ["propio", "externo"] as const;

export const Tesauro = z.object({
  id: z.number(),
  nombre: z.string(),
  fuente: z.enum(FUENTES_TESAURO),
  version: z.string().nullable(),
  activo: z.boolean(),
  terminos: z.number(),
});

export const TesauroDatos = z.object({
  nombre: nombre("Escribe el nombre del tesauro"),
  fuente: z.enum(FUENTES_TESAURO, "Elige si el tesauro es propio o externo"),
  version: opcional(50),
});

// ---------------------------------------------------------------- términos (RF-16, RF-19, RF-20)

export const Termino = z.object({
  id: z.number(),
  etiqueta: z.string(),
  padreId: z.number().nullable(),
  notaAlcance: z.string().nullable(),
  codigoOrigen: z.string().nullable(),
  activo: z.boolean(),
  sinonimos: z.array(z.string()),
  /** Cuántos términos específicos tiene, para navegar la jerarquía sin traerla entera. */
  especificos: z.number(),
  /** Cuántas piezas lo usan (RF-20). */
  enUso: z.number(),
});

export const TerminoDatos = z
  .object({
    etiqueta: nombre("Escribe el término preferido"),
    padreId: z.number().int().positive().nullable(),
    notaAlcance: opcional(2000),
    codigoOrigen: opcional(300),
    sinonimos: z.array(z.string().trim().min(1, "Un sinónimo no puede quedar vacío").max(200)).max(50),
  })
  .refine(
    (t) =>
      new Set(t.sinonimos.map(clave)).size === t.sinonimos.length &&
      !t.sinonimos.some((s) => clave(s) === clave(t.etiqueta)),
    { message: "Hay sinónimos repetidos o iguales al término preferido", path: ["sinonimos"] },
  );

/** Para comparar etiquetas como la BD: sin tildes ni mayúsculas. */
function clave(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // marcas diacríticas: quita las tildes
    .toLowerCase()
    .trim();
}

export const FiltroTerminos = z.object({
  /** Términos específicos de este término; sin él, los de primer nivel. */
  padreId: z.coerce.number().int().positive().optional(),
});

export const BusquedaTermino = z.object({
  q: z.string().trim().min(1, "Escribe al menos una letra").max(100),
  /** Solo los activos: lo que se ofrece al llenar una ficha (RF-20). */
  soloActivos: z.enum(["si", "no"]).default("si"),
});

/** Un resultado del autocompletado: siempre el término preferido, aunque se haya encontrado por un sinónimo (RF-19). */
export const TerminoEncontrado = z.object({
  id: z.number(),
  etiqueta: z.string(),
  /** El sinónimo que coincidió, si la búsqueda no encontró el término por su etiqueta. */
  sinonimo: z.string().nullable(),
  /** Del más genérico al término: «Cerámica › Arcilla cocida». */
  ruta: z.array(z.string()),
  activo: z.boolean(),
});

// ---------------------------------------------------------------- diccionarios (RF-18)

export const Diccionario = z.object({
  id: z.number(),
  clave: z.string(),
  nombre: z.string(),
  valores: z.array(z.object({ id: z.number(), etiqueta: z.string(), orden: z.number(), activo: z.boolean() })),
});

export const DiccionarioNuevo = z.object({ nombre: nombre("Escribe el nombre del diccionario") });

export const ValorDiccionarioDatos = z.object({
  etiqueta: nombre("Escribe el valor"),
  orden: z.number("Escribe el orden").int().min(0).max(100_000).optional(),
});

// ---------------------------------------------------------------- normalización de valores históricos (RF-21)

export const FiltroNormalizacion = z.object({
  campoId: z.coerce.number().int().positive(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamano: z.coerce.number().int().min(1).max(100).default(50),
});

export const ValorHistorico = z.object({
  valor: z.string(),
  piezas: z.number(),
  /** Un término del tesauro del campo cuyo nombre o sinónimo coincide exactamente, sin tildes ni mayúsculas. */
  sugerido: z.object({ id: z.number(), etiqueta: z.string() }).nullable(),
});

export const ListadoValoresHistoricos = z.object({
  total: z.number(),
  items: z.array(ValorHistorico),
});

export const Normalizacion = z.object({
  campoId: z.number().int().positive(),
  terminoId: z.number().int().positive("Elige el término"),
  valores: z.array(z.string().min(1)).min(1, "Elige al menos un valor").max(500),
});

// ---------------------------------------------------------------- importación de tesauros (RF-17)

/** Las columnas de la plantilla, por clave interna y como se escriben en la primera fila del archivo. */
export const COLUMNAS_TESAURO = {
  termino: "término",
  generico: "término genérico",
  sinonimos: "sinónimos",
  nota: "nota de alcance",
  codigo: "código de origen",
  codigoGenerico: "código del genérico",
} as const;
/** Los sinónimos de una celda se separan con «|»: el «;» separa las columnas del CSV que guarda Excel en español. */
export const SEPARADOR_SINONIMOS = "|";

export const TIPOS_HOJA = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
] as const;

export const SubidaHoja = z.object({
  tipoContenido: z.enum(TIPOS_HOJA, "Sube un Excel (.xlsx, .xls) o un CSV"),
  bytes: z.number().int().positive("El archivo está vacío"),
});

export const ImportacionTesauro = z.object({
  /** La clave que devolvió la subida (`imports/tesauros/...`). */
  clave: z.string().min(1).max(300),
  nombreArchivo: z.string().trim().min(1).max(255),
});

export const ResultadoImportacion = z.object({
  /** Términos nuevos. */
  creados: z.number(),
  /** Filas cuyo término ya existía en el tesauro: no se tocaron. */
  omitidos: z.number(),
  sinonimos: z.number(),
});
