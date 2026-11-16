import { z } from "zod";
import { ValorCampo } from "./piezas";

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

export const ResultadoExtraccion = z.object({ motor: z.string(), propuestas: z.array(Propuesta) });

// ---------------------------------------------------------------- búsqueda semántica (RIA-02)

export const BusquedaSemantica = z.object({
  q: z.string().trim().min(3, "Escribe al menos 3 caracteres").max(500),
  limite: z.coerce.number().int().min(1).max(50).default(20),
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
