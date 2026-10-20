// Valida la sesión y arma la política del usuario en cada request (D-16). Los componentes no consultan la
// sesión por su cuenta: leen `c.var.principal`.
import type { MiddlewareHandler } from "hono";
import type { Accion, Modulo } from "@matp/esquemas";
import { auth } from "../autenticacion/auth";
import { cargarPolitica } from "../acceso/politica";
import type { Entorno } from "./tipos";

export const requiereSesion: MiddlewareHandler<Entorno> = async (c, next) => {
  const sesion = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!sesion) return c.json({ error: "Inicia sesión" }, 401);
  const politica = await cargarPolitica(sesion.user.id);
  if (!politica) return c.json({ error: "Usuario desactivado" }, 401);
  c.set("principal", politica);
  await next();
};

/** Corta con 403 si el rol no tiene la acción en el módulo (RF-52). Va en `middleware` de cada ruta. */
export const requierePermiso =
  (modulo: Modulo, accion: Accion): MiddlewareHandler<Entorno> =>
  async (c, next) => {
    if (!c.var.principal.permisos.has(`${modulo}:${accion}`))
      return c.json({ error: "No tienes permiso para esta acción" }, 403);
    await next();
  };
