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
});

export const Rol = z.object({ id: z.number(), nombre: z.string(), descripcion: z.string().nullable() });

export const Usuario = z.object({
  id: z.string(),
  nombre: z.string(),
  usuario: z.string(),
  rolId: z.number().nullable(),
  rol: z.string().nullable(),
  activo: z.boolean(),
});

export const UsuarioNuevo = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre").max(200),
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._]{3,30}$/, "De 3 a 30 caracteres: letras, números, punto o guion bajo"),
  contrasena: z.string().min(12, "Al menos 12 caracteres").max(128),
  rolId: z.number().int().positive("Elige un rol"),
});

export const UsuarioCambios = z
  .object({ activo: z.boolean(), rolId: z.number().int().positive() })
  .partial()
  .refine((c) => c.activo !== undefined || c.rolId !== undefined, "No hay cambios");
