import { z } from "zod";

export const MODULOS = [
  "piezas",
  "vocabularios",
  "estado_ubicacion",
  "importacion",
  "consulta",
  "seguridad",
  "configuracion",
  "colecciones",
] as const;
export const ACCIONES = ["ver", "crear", "editar", "aprobar", "exportar"] as const;
export type Modulo = (typeof MODULOS)[number];
export type Accion = (typeof ACCIONES)[number];
/** Un permiso como texto: `piezas:editar`. */
export type Permiso = `${Modulo}:${Accion}`;

/** Lo que la SPA necesita saber de la sesión para mostrar u ocultar acciones. La API vuelve a verificar todo. */
export const Sesion = z.object({
  usuario: z.object({ id: z.string(), nombre: z.string(), usuario: z.string() }),
  rol: z.string().nullable(),
  permisos: z.array(z.string()),
  /** Lo que el rol no ve (RF-57), para no mostrarlo. La API lo quita de todos modos. */
  ocultos: z.array(z.string()),
  /** Si la IA está habilitada (RIA-01, RIA-02): sin ella, la SPA no ofrece sus funciones. */
  ia: z.boolean(),
});

/** Todos los permisos posibles, como `modulo:accion`. */
export const PERMISOS = MODULOS.flatMap((m) => ACCIONES.map((a) => `${m}:${a}` as Permiso));

export const Rol = z.object({ id: z.number(), nombre: z.string(), descripcion: z.string().nullable() });

/** Un rol con sus permisos y lo que no ve (RF-52, RF-57). Los precargados son un borrador (P-04): se editan igual. */
export const RolDetalle = Rol.extend({
  precargado: z.boolean(),
  permisos: z.array(z.string()),
  ocultos: z.array(z.string()),
  usuarios: z.number(),
});

export const RolDatos = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre del rol").max(100),
  descripcion: z.string().trim().max(500).nullable().default(null),
  permisos: z.array(z.enum(PERMISOS as [Permiso, ...Permiso[]])).max(PERMISOS.length),
});

/**
 * Además de los campos de la ficha, se pueden ocultar enteros las fotos y los documentos (guía §4) y los datos de
 * origen que trajo la importación (RF-37), que pueden incluir datos personales.
 */
export const OCULTABLES_EXTRA = ["fotos", "documentos", "datos_origen"] as const;

/** Lo que un rol no ve: claves de campos de la ficha, `fotos`, `documentos` o `datos_origen` (RF-57). */
export const Visibilidad = z.object({
  ocultos: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/, "Clave de campo inválida")).max(500),
});

export const Usuario = z.object({
  id: z.string(),
  nombre: z.string(),
  usuario: z.string(),
  rolId: z.number().nullable(),
  rol: z.string().nullable(),
  activo: z.boolean(),
});

const contrasena = z.string().min(12, "Al menos 12 caracteres").max(128);

export const UsuarioNuevo = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre").max(200),
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._]{3,30}$/, "De 3 a 30 caracteres: letras, números, punto o guion bajo"),
  contrasena,
  rolId: z.number().int().positive("Elige un rol"),
});

export const UsuarioCambios = z
  .object({
    nombre: z.string().trim().min(1, "Escribe el nombre").max(200),
    activo: z.boolean(),
    rolId: z.number().int().positive(),
  })
  .partial()
  .refine((c) => Object.values(c).some((v) => v !== undefined), "No hay cambios");

/** El administrador le pone una contraseña nueva a otro usuario (RF-51). */
export const ContrasenaRestablecida = z.object({ contrasena });

/** El propio usuario cambia su contraseña (RF-50): tiene que escribir la actual. */
export const CambioContrasena = z
  .object({ actual: z.string().min(1, "Escribe tu contraseña actual").max(128), nueva: contrasena })
  .refine((c) => c.actual !== c.nueva, { message: "La nueva tiene que ser distinta de la actual", path: ["nueva"] });
