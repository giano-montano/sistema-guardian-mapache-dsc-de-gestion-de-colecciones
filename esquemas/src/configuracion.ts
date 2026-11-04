// Componente `configuracion` (RF-54, RF-55, RF-56, RF-58, RF-59). Todo lo que el museo debe poder cambiar sin
// redesplegar (RNF-06).
import { z } from "zod";

const nombre = (mensaje: string) => z.string().trim().min(1, mensaje).max(200);
const texto = z.string().trim().max(2000);

/** Activa o desactiva un elemento configurable. Nada se elimina: lo inactivo no se ofrece en registros nuevos. */
export const Activacion = z.object({ activo: z.boolean() });
export const IdCreado = z.object({ id: z.number() });

// ---------------------------------------------------------------- tipos de identificador (RF-55)

export const TipoIdentificador = z.object({
  id: z.number(),
  nombre: z.string(),
  unico: z.boolean(),
  inmutable: z.boolean(),
});

/** Un tipo con todas sus reglas, como lo ve el administrador. */
export const TipoIdentificadorConfig = TipoIdentificador.extend({
  correlativo: z.boolean(),
  formato: z.string().nullable(),
  formatoEtiqueta: z.string().nullable(),
  activo: z.boolean(),
  regimenIds: z.array(z.number()),
});

export const TipoIdentificadorDatos = z
  .object({
    nombre: nombre("Escribe el nombre del tipo"),
    unico: z.boolean(),
    correlativo: z.boolean(),
    inmutable: z.boolean(),
    /** Expresión regular que debe cumplir el código. Vacío: formato libre. */
    formato: z
      .string()
      .trim()
      .max(200)
      .refine((f) => !f || esExpresionValida(f), "La expresión del formato no es válida")
      .optional(),
    formatoEtiqueta: z.string().trim().max(100).optional(),
    regimenIds: z.array(z.number().int().positive()).min(1, "Elige al menos un régimen de tenencia donde aplica"),
  })
  .refine((t) => !t.correlativo || t.unico, {
    message: "Un identificador correlativo tiene que ser único",
    path: ["unico"],
  })
  .refine((t) => !t.formato || t.formatoEtiqueta, {
    message: "Explica el formato con palabras, por ejemplo «4 dígitos»",
    path: ["formatoEtiqueta"],
  });

function esExpresionValida(patron: string) {
  try {
    new RegExp(patron);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- regímenes de tenencia (RF-56)

export const RegimenTenencia = z.object({
  id: z.number(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  activo: z.boolean(),
  /** Tipos de identificador que admite. */
  tipoIdentificadorIds: z.array(z.number()),
});

export const RegimenTenenciaDatos = z.object({
  nombre: nombre("Escribe el nombre del régimen"),
  descripcion: texto.optional(),
  tipoIdentificadorIds: z.array(z.number().int().positive()),
});

// ---------------------------------------------------------------- catálogo de campos de la ficha (RF-54)

export const TIPOS_CAMPO = [
  "sistema",
  "texto",
  "texto_largo",
  "numero",
  "fecha",
  "medida",
  "termino",
  "diccionario",
  "si_no",
] as const;
export const ETIQUETAS_TIPO_CAMPO: Record<(typeof TIPOS_CAMPO)[number], string> = {
  sistema: "Propio del sistema",
  texto: "Texto",
  texto_largo: "Texto largo",
  numero: "Número",
  fecha: "Fecha",
  medida: "Medida",
  termino: "Término de tesauro",
  diccionario: "Valor de diccionario",
  si_no: "Sí / no",
};
/** Tipos de un campo nuevo. `sistema` es solo de los campos base. */
export const TIPOS_CAMPO_NUEVO = [
  "texto",
  "texto_largo",
  "numero",
  "fecha",
  "medida",
  "termino",
  "diccionario",
  "si_no",
] as const;

export const CampoFicha = z.object({
  id: z.number(),
  clave: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(TIPOS_CAMPO),
  grupo: z.string(),
  orden: z.number(),
  obligatorio: z.boolean(),
  esBase: z.boolean(),
  activo: z.boolean(),
  /** El tesauro de un campo de tipo `termino`, o el diccionario de uno de tipo `diccionario` (RF-54). */
  tesauroId: z.number().nullable(),
  diccionarioId: z.number().nullable(),
});

const idVocabulario = z.number().int().positive().nullable();

export const CampoNuevo = z
  .object({
    etiqueta: nombre("Escribe la etiqueta del campo"),
    tipo: z.enum(TIPOS_CAMPO_NUEVO, "Elige el tipo del campo"),
    grupo: nombre("Escribe el grupo del formulario"),
    obligatorio: z.boolean().default(false),
    tesauroId: idVocabulario.default(null),
    diccionarioId: idVocabulario.default(null),
  })
  .refine((c) => (c.tipo === "termino") === (c.tesauroId !== null), {
    message: "Un campo de término lleva su tesauro, y los demás no",
    path: ["tesauroId"],
  })
  .refine((c) => (c.tipo === "diccionario") === (c.diccionarioId !== null), {
    message: "Un campo de diccionario lleva su diccionario, y los demás no",
    path: ["diccionarioId"],
  });

export const CampoCambios = z
  .object({
    etiqueta: nombre("La etiqueta no puede quedar vacía"),
    grupo: nombre("El grupo no puede quedar vacío"),
    orden: z.number().int().min(0).max(100_000),
    obligatorio: z.boolean(),
    /** Solo en un campo de término o de diccionario, según su tipo. */
    tesauroId: idVocabulario,
    diccionarioId: idVocabulario,
  })
  .partial()
  .refine((c) => Object.values(c).some((v) => v !== undefined), "No hay cambios");

// ---------------------------------------------------------------- reglas de importación (RF-58)

export const CriterioDuplicado = z
  .object({
    /** Claves de los campos que se comparan. */
    campos: z.array(z.string().min(1)).min(1, "Elige al menos un campo"),
    comparacion: z.enum(["exacta", "similitud"]),
    /** Similitud mínima, de 0,5 a 1. Solo para la comparación por similitud. */
    umbral: z
      .number("Escribe el umbral, de 0,5 a 1")
      .min(0.5, "El umbral va de 0,5 a 1")
      .max(1, "El umbral va de 0,5 a 1")
      .nullable(),
  })
  .refine((c) => (c.comparacion === "similitud") === (c.umbral !== null), {
    message: "La comparación por similitud necesita un umbral, y la exacta no lo lleva",
    path: ["umbral"],
  });

export const ReglasImportacion = z.object({
  requiereAprobacion: z.boolean(),
  /** Permiso que aprueba un lote, como `importacion:aprobar`. */
  permisoAprobacion: z.enum(["importacion:aprobar", "piezas:aprobar"]),
  criteriosDuplicado: z.array(CriterioDuplicado).max(10),
});

// ---------------------------------------------------------------- institución (RF-59)

export const Institucion = z.object({
  nombre: nombre("Escribe el nombre de la institución"),
  sigla: z.string().trim().min(1, "Escribe la sigla").max(20),
  propietarioLegal: nombre("Escribe el propietario legal de las piezas"),
  direccion: z.string().trim().max(500),
  telefono: z.string().trim().max(50),
  correo: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email("Escribe un correo válido").max(200)])),
  web: z.string().trim().max(200),
});
