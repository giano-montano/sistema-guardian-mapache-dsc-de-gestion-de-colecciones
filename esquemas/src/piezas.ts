// Componente `piezas`: la ficha (RF-01), sus identificadores (RF-03 a RF-05), colecciones (RF-07, RF-08), tenencia
// (RF-09), estado y ubicación con historial (RF-22 a RF-26), información incompleta (RF-27) y curación (RF-40).
//
// Los campos configurables de la ficha llegan en `valores`, con la clave del campo (RF-54). Aquí solo se valida su
// forma; la API los valida contra el catálogo de campos vigente (RF-12): tipo, obligatoriedad y vocabulario.
import { z } from "zod";
import { Paginacion } from "./comun";
import { DatosOrigen } from "./importacion";

const id = z.number().int().positive();
const nombre = (mensaje: string) => z.string().trim().min(1, mensaje).max(200);
const texto = z.string().trim().max(2000);

/**
 * Valor de un campo configurable, según su tipo: texto, texto largo, medida y fecha (AAAA-MM-DD) como texto; número;
 * sí / no; diccionario, el id del valor; término, los ids de los términos (un campo admite varios). null lo vacía.
 */
export const ValorCampo = z.union([z.string().max(20_000), z.number(), z.boolean(), z.array(id).max(50), z.null()]);
export const ValoresFicha = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), ValorCampo);

export const IdentificadorNuevo = z.object({
  tipoId: z.number().int().positive("Elige el tipo"),
  /** Vacío: si el tipo es correlativo, la API asigna el siguiente valor (RF-55). */
  valor: z.string().trim().max(100).default(""),
});

export const PiezaNueva = z.object({
  denominacion: z.string().trim().min(1, "La denominación es obligatoria").max(500),
  identificadores: z.array(IdentificadorNuevo).max(20).default([]),
  coleccionId: id.nullable().default(null),
  /** Sin indicar: el régimen de la colección, si tiene (RF-09). */
  regimenId: id.nullable().optional(),
  condicionesUso: texto.optional(),
  estadoId: id.nullable().default(null),
  ubicacionId: id.nullable().default(null),
  valores: ValoresFicha.default({}),
});

export const PiezaCambios = z
  .object({
    denominacion: z.string().trim().min(1, "La denominación es obligatoria").max(500).optional(),
    coleccionId: id.nullable().optional(),
    regimenId: id.nullable().optional(),
    condicionesUso: texto.optional(),
    /** El cambio de ubicación queda en el historial sin formulario de traslado (RF-26). No se puede quitar. */
    ubicacionId: id.optional(),
    valores: ValoresFicha.optional(),
  })
  .refine((c) => Object.values(c).some((v) => v !== undefined), "No hay cambios");

export const Baja = z.object({ motivo: z.string().trim().min(3, "Escribe el motivo").max(1000) });

// ---------------------------------------------------------------- identificadores (RF-03 a RF-05)

export const IdentificadorCambio = z.object({ valor: z.string().trim().min(1, "Escribe el código").max(100) });

/** Corrección de un identificador inmutable, por excepción (RF-05). */
export const IdentificadorCorreccion = IdentificadorCambio.extend({
  motivo: z.string().trim().min(3, "Escribe el motivo de la corrección").max(1000),
});

export const RutaIdentificador = z.object({
  id: z.coerce.number().int().positive(),
  identificadorId: z.coerce.number().int().positive(),
});

export const IdentificadorAsignado = z.object({ id: z.number(), valor: z.string() });

// ---------------------------------------------------------------- estado y curación (RF-22, RF-23, RF-40)

export const EstadoCambio = z.object({
  estadoId: z.number().int().positive("Elige el estado"),
  motivo: z.string().trim().min(3, "Escribe el motivo del cambio").max(1000),
});

export const REVISIONES = ["pendiente", "en_revision", "validado"] as const;
export const ETIQUETAS_REVISION: Record<(typeof REVISIONES)[number], string> = {
  pendiente: "Pendiente",
  en_revision: "En revisión",
  validado: "Validado",
};
export const RevisionCambio = z.object({ revision: z.enum(REVISIONES) });

// ---------------------------------------------------------------- colecciones (RF-07, RF-09)

export const Coleccion = z.object({
  id: z.number(),
  nombre: z.string(),
  /** Con las colecciones padre: «Textiles › Mantas». */
  ruta: z.string(),
  padreId: z.number().nullable(),
  descripcion: z.string().nullable(),
  regimenId: z.number().nullable(),
  condicionesUso: z.string().nullable(),
  activo: z.boolean(),
  piezas: z.number(),
});

export const ColeccionDatos = z.object({
  nombre: nombre("Escribe el nombre de la colección"),
  padreId: id.nullable().default(null),
  descripcion: texto.optional(),
  regimenId: id.nullable().default(null),
  condicionesUso: texto.optional(),
});

// ---------------------------------------------------------------- ubicaciones (RF-24)

export const Ubicacion = z.object({
  id: z.number(),
  nombre: z.string(),
  ruta: z.string(),
  padreId: z.number().nullable(),
  nivel: z.string(),
  orden: z.number(),
  activo: z.boolean(),
  piezas: z.number(),
});

export const UbicacionDatos = z.object({
  nombre: nombre("Escribe el nombre de la ubicación"),
  padreId: id.nullable().default(null),
  /** Sede, ambiente, mueble, contenedor…: el museo define los niveles. */
  nivel: nombre("Escribe el nivel, por ejemplo «Sede» o «Vitrina»").max(60),
  orden: z.number("Escribe el orden").int().min(0).max(100_000).default(0),
});

// ---------------------------------------------------------------- lectura (consulta)

export const Identificador = z.object({
  id: z.number(),
  tipoId: z.number(),
  tipo: z.string(),
  inmutable: z.boolean(),
  valorOriginal: z.string(),
  valorNormalizado: z.string(),
});

const Referencia = z.object({ id: z.number(), nombre: z.string() }).nullable();

export const FichaPieza = z.object({
  id: z.number(),
  denominacion: z.string(),
  /** Los campos configurables, por clave. Los de diccionario guardan el id del valor. */
  valores: z.record(z.string(), z.unknown()),
  /** Los términos de los campos con tesauro. Sin término, es un valor histórico pendiente de normalizar (RF-21). */
  terminos: z.array(
    z.object({
      campoId: z.number(),
      terminoId: z.number().nullable(),
      etiqueta: z.string().nullable(),
      valorOriginal: z.string(),
    }),
  ),
  identificadores: z.array(Identificador),
  coleccion: Referencia,
  regimen: Referencia,
  condicionesUso: z.string().nullable(),
  estado: Referencia,
  ubicacion: Referencia,
  /** Los campos obligatorios que le faltan (RF-27). */
  faltantes: z.array(z.object({ clave: z.string(), etiqueta: z.string() })),
  revision: z.enum(REVISIONES).nullable(),
  validadoPor: z.string().nullable(),
  validadoEn: z.string().nullable(),
  historialEstado: z.array(
    z.object({
      anterior: z.string().nullable(),
      nuevo: z.string(),
      motivo: z.string(),
      usuario: z.string(),
      en: z.string(),
    }),
  ),
  historialUbicacion: z.array(
    z.object({ anterior: z.string().nullable(), nuevo: z.string(), usuario: z.string(), en: z.string() }),
  ),
  creadoPor: z.string(),
  creadoEn: z.string(),
  modificadoPor: z.string(),
  modificadoEn: z.string(),
  bajaEn: z.string().nullable(),
  bajaMotivo: z.string().nullable(),
  /** Los valores del archivo de cada importación que tocó la pieza (RF-37). Vacío si el rol no los ve (RF-57). */
  origen: z.array(DatosOrigen),
});

const FiltroCampo = z
  .string()
  .trim()
  .max(250)
  .regex(/^[a-z][a-z0-9_]*:.+$/, "Cada filtro por campo va como clave:valor");

export const FiltrosPiezas = Paginacion.extend({
  /** Una sola caja de búsqueda: un código en cualquier formato, o parte de la denominación o de la descripción (RF-41, RF-42). */
  q: z.string().trim().max(200).optional(),
  /** Código en cualquier formato: se compara normalizado (RF-41). */
  codigo: z.string().trim().max(100).optional(),
  /** Texto libre sobre la denominación y la descripción (RF-42). */
  texto: z.string().trim().max(200).optional(),
  /** Las dadas de baja solo las ve quien puede restaurarlas (RF-13). */
  estado: z.enum(["activas", "bajas"]).default("activas"),
  /** Sin ningún identificador de este tipo: pendientes de asignación de código (RF-06). */
  sinTipoId: z.coerce.number().int().positive().optional(),
  /** Como `sinTipoId`, pero solo las piezas cuyo régimen admite ese tipo: una en comodato no espera código I (RF-06). */
  pendienteTipoId: z.coerce.number().int().positive().optional(),
  /** «si»: sin ninguna fotografía vigente, la lista de trabajo del catalogador (RF-10). «no»: solo las que tienen. */
  sinFotos: z.enum(["si", "no"]).optional(),
  /** Sin estado o sin ubicación registrados: los grupos «sin dato» de los reportes (RF-46). */
  sinEstado: z.enum(["si"]).optional(),
  sinUbicacion: z.enum(["si"]).optional(),
  /** Con `ubicacionId`: solo las piezas que están exactamente ahí, sin las de las ubicaciones que dependen de ella. */
  ubicacionExacta: z.enum(["si"]).optional(),
  /** Con campos obligatorios vacíos (RF-27). */
  incompletas: z.enum(["si", "no"]).optional(),
  estadoId: z.coerce.number().int().positive().optional(),
  revision: z.enum(REVISIONES).optional(),
  /** Incluyen las subcolecciones y las ubicaciones que dependen de la elegida (RF-42). */
  coleccionId: z.coerce.number().int().positive().optional(),
  ubicacionId: z.coerce.number().int().positive().optional(),
  regimenId: z.coerce.number().int().positive().optional(),
  /**
   * Filtros por los campos configurables, como `clave:valor`; se repite para combinarlos (RF-42, RF-43). Un término
   * incluye a sus específicos; un diccionario se compara por el id del valor; un texto, por contener, sin tildes.
   */
  campo: z.union([FiltroCampo, z.array(FiltroCampo).max(20, "Combina hasta 20 filtros por campo")]).optional(),
});

export const PiezaListada = z.object({
  id: z.number(),
  denominacion: z.string(),
  identificadores: z.array(z.object({ tipo: z.string(), valor: z.string() })),
  estado: z.string().nullable(),
  incompleta: z.boolean(),
  revision: z.enum(REVISIONES).nullable(),
  bajaEn: z.string().nullable(),
  coleccion: z.string().nullable(),
  ubicacion: z.string().nullable(),
  /** URL de lectura de corta vida de la imagen principal (A-03). Null: sin foto, o el rol no ve las fotos (RF-57). */
  miniatura: z.string().nullable(),
});

/** Lo que muestra Inicio: el estado del catálogo y lo que espera trabajo (RF-06, RF-27, RF-40, RNF-02). */
export const ResumenCatalogo = z.object({
  activas: z.number(),
  incompletas: z.number(),
  /** Porcentaje de piezas activas sin campos obligatorios vacíos. */
  completitud: z.number(),
  enCuracion: z.number(),
  /** El tipo de código principal: el único e inmutable (con la configuración precargada, el código I). */
  tipoPrincipal: z.object({ id: z.number(), nombre: z.string() }).nullable(),
  /** Piezas que esperan ese código. Null: no hay tipo principal, o el rol no ve los identificadores (RF-57). */
  pendientesDeCodigo: z.number().nullable(),
  /** Null: el rol no ve las fotos (RF-57). */
  sinFotos: z.number().nullable(),
  /** Vacío si el rol no ve el estado (RF-57). */
  porEstado: z.array(z.object({ estado: z.string().nullable(), piezas: z.number() })),
});

export const ListadoPiezas = z.object({
  pagina: z.number(),
  tamano: z.number(),
  total: z.number(),
  items: z.array(PiezaListada),
});

export const PiezaCreada = z.object({ id: z.number() });
