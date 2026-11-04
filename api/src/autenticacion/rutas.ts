// Componente `autenticacion`. Iniciar y cerrar sesión son rutas de BetterAuth (/api/auth/*, montadas en http/app.ts);
// aquí va lo propio: quién soy y qué puedo hacer, para que la SPA muestre solo lo permitido, y cambiar la propia
// contraseña (RF-50). Montadas en /api/sesion.
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { CambioContrasena, Ok, Sesion } from "@matp/esquemas";
import { config } from "../config";
import { transaccion } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import type { Entorno } from "../http/tipos";
import { auth } from "./auth";
import { cambiarContrasena } from "./contrasena";

export const rutasSesion = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      tags: ["autenticacion"],
      summary: "Usuario de la sesión, su rol y sus permisos",
      responses: { 200: { description: "Sesión", ...json(Sesion) }, ...respuestasDeError(401) },
    }),
    (c) => {
      const p = c.var.principal;
      return c.json(
        {
          usuario: { id: p.usuarioId, nombre: p.nombre, usuario: p.usuario },
          rol: p.rol,
          permisos: [...p.permisos],
          ocultos: [...p.ocultos],
          ia: config.ia().habilitada,
        },
        200,
      );
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/contrasena",
      tags: ["autenticacion"],
      summary: "Cambia la propia contraseña y cierra las demás sesiones (RF-50)",
      request: { body: { required: true, ...json(CambioContrasena) } },
      responses: { 200: { description: "Cambiada", ...json(Ok) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const sesion = await auth.api.getSession({ headers: c.req.raw.headers });
      if (!sesion) throw new ErrorDeNegocio(400, "Inicia sesión de nuevo");
      await transaccion((tx) => cambiarContrasena(tx, c.var.principal.usuarioId, datos, sesion.session.token));
      return c.json({ ok: true as const }, 200);
    },
  );
