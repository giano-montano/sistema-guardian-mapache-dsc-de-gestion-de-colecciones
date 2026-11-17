import { z } from "zod";
import { FiltrosPiezas, ValorCampo } from "./piezas";

// ---------------------------------------------------------------- extracción desde texto libre (RIA-01)

export const PedidoExtraccion = z.object({
  texto: z
    .string()
    .trim()
    .min(10, "Escribe o pega un texto más largo para analizar")
    .max(8000, "El texto pasa de 8 000 caracteres: analiza una parte"),
});

/**
 * Un dato que la IA propone para la ficha. Nada se guarda: el usuario elige qué aplicar y lo guarda con la edición
 * normal de la ficha, que valida y audita (RIA-01).
 */
export const Propuesta = z.object({
  clave: z.string(),
  etiqueta: z.string(),
  /** Listo para la ficha: el id del valor de diccionario, los ids de los términos, la fecha AAAA-MM-DD… */
  valor: ValorCampo,
  /** Como se lee: la etiqueta del término o del valor de la lista. */
  mostrado: z.string(),
  actual: z.string().nullable(),
  /** De 0 a 1. Baja si la frase de origen no aparece tal cual en el texto. */
  confianza: z.number(),
  /** La frase del texto que sustenta el dato. */
  fuente: z.string(),
  /** Falso si no hay un término o un valor de la lista equivalente: hay que normalizarlo a mano. */
  aplicable: z.boolean(),
  nota: z.string().nullable(),
});

/** Lo mínimo que tiene que haber escrito en la ficha para sugerir campos vacíos (EI-04): la SPA y la API usan el mismo. */
export const MINIMO_TEXTO_SUGERENCIAS = 40;
/** Lo máximo que se analiza del texto (el resto se recorta): la SPA y la API usan el mismo. */
export const MAXIMO_TEXTO_SUGERENCIAS = 8000;

export const ResultadoExtraccion = z.object({ motor: z.string(), propuestas: z.array(Propuesta) });

// ---------------------------------------------------------------- completar la ficha desde lo escrito (EI-06)

/**
 * El texto largo tal como está en el formulario (guardado o no) y las claves de los campos que están vacíos en el
 * formulario: solo para esos se propone y se pregunta.
 */
export const PedidoSugerencias = z.object({
  // Sin tope aquí: el servidor analiza solo los primeros MAXIMO_TEXTO_SUGERENCIAS caracteres.
  texto: z.string().trim(),
  vacios: z.array(z.string().max(100)).max(100),
});

/** Una pregunta corta sobre un campo vacío que el texto menciona de forma incompleta. No se guarda. */
export const Pregunta = z.object({ clave: z.string(), etiqueta: z.string(), pregunta: z.string() });

export const ResultadoSugerencias = ResultadoExtraccion.extend({ preguntas: z.array(Pregunta) });

// ---------------------------------------------------------------- búsqueda semántica (RIA-02)

/**
 * La consulta y, opcionalmente, los mismos filtros de la lista de piezas (colección, ubicación, estado, campos…): así la
 * búsqueda por significado de la pantalla de Piezas respeta lo que la persona ya filtró (EI-01). Sin filtros, busca en
 * todas las activas, como siempre.
 */
export const BusquedaSemantica = FiltrosPiezas.omit({
  pagina: true,
  tamano: true,
  q: true,
  codigo: true,
  texto: true,
  estado: true,
}).extend({
  q: z.string().trim().min(3, "Escribe al menos 3 caracteres").max(500),
  limite: z.coerce.number().int().min(1).max(50).default(20),
  /**
   * Descarta lo que se parece menos que esto (de 0 a 1). Sin él, no descarta nada. En una consulta escrita el valor
   * absoluto no mide la relevancia (un acierto puede puntuar menos que un error): sirve solo para quitar el ruido.
   */
  minimo: z.coerce.number().min(0).max(1).optional(),
});

export const ResultadoSemantico = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      denominacion: z.string(),
      identificadores: z.string().nullable(),
      /** Similitud de coseno, de 0 a 1. */
      similitud: z.number(),
    }),
  ),
  /** Piezas activas que todavía no están en el índice: no aparecen hasta indexarlas. */
  sinIndexar: z.number(),
});

// ---------------------------------------------------------------- índice

export const EstadoIndice = z.object({
  habilitada: z.boolean(),
  modelo: z.string(),
  piezas: z.number(),
  indexadas: z.number(),
  pendientes: z.number(),
});

/** El resultado de indexar una sola pieza (EI-03): si quedó en el índice. */
export const PiezaIndexada = z.object({ indexada: z.boolean() });

// ---------------------------------------------------------------- piezas parecidas (EI-02)

export const FiltroParecidas = z.object({
  limite: z.coerce.number().int().min(1).max(10).default(5),
  /** Parecido mínimo, de 0 a 1. Sin él, el de la configuración (`IA_UMBRAL_PARECIDAS`). */
  minimo: z.coerce.number().min(0).max(1).optional(),
});

export const ResultadoParecidas = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      denominacion: z.string(),
      /** Similitud de coseno, de 0 a 1. */
      similitud: z.number(),
      /** URL de lectura de corta vida de la imagen principal. Null: sin foto, o el rol no ve las fotos (RF-57). */
      miniatura: z.string().nullable(),
    }),
  ),
  /** Verdadero si la pieza todavía no tiene su vector al día: la SPA pide indexarla y consulta otra vez. */
  pendiente: z.boolean(),
});

// ---------------------------------------------------------------- normalización asistida (EI-07)

/**
 * Desde qué confianza una propuesta de término entra en «Asignar las seguras». Es la confianza que declara el propio modelo
 * (no está calibrada): con Groq real varía entre 0.95 y 1 para el mismo tipo de caso. Por eso el lote nunca se aplica solo:
 * pide una confirmación que lista qué valor va a qué término, y lo dudoso se acepta uno por uno.
 */
export const CONFIANZA_SEGURA = 0.95;
/** Un valor histórico más largo que esto no se manda a la IA (suele ser texto pegado por error). */
export const MAXIMO_VALOR_NORMALIZACION = 300;

/** Valores históricos (sin coincidencia exacta) de un campo con tesauro, para proponerles un término existente. */
export const PedidoNormalizacionIa = z.object({
  campoId: z.number().int().positive(),
  valores: z.array(z.string().trim().min(1).max(MAXIMO_VALOR_NORMALIZACION)).min(1, "Elige al menos un valor").max(50),
});

export const ResultadoNormalizacionIa = z.object({
  motor: z.string(),
  /** Verdadero si el tesauro tiene más términos de los que se le muestran a la IA: «ninguno» puede ser falso. */
  truncado: z.boolean(),
  items: z.array(
    z.object({
      valor: z.string(),
      /** El término del tesauro que dice lo mismo, o null si ninguno lo dice: nunca se crea uno. */
      termino: z.object({ id: z.number(), etiqueta: z.string() }).nullable(),
      confianza: z.number(),
      motivo: z.string(),
    }),
  ),
});
