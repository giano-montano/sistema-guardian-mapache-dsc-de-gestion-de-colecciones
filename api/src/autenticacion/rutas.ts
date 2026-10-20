// Componente `autenticacion`. Iniciar y cerrar sesión son rutas de BetterAuth (/api/auth/*, montadas en http/app.ts);
// aquí va lo propio: quién soy y qué puedo hacer, para que la SPA muestre solo lo permitido.
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { Sesion } from "@matp/esquemas";
import { json, respuestasDeError } from "../http/openapi";
import type { Entorno } from "../http/tipos";

export const rutasSesion = new OpenAPIHono<Entorno>().openapi(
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
      { usuario: { id: p.usuarioId, nombre: p.nombre, usuario: p.usuario }, rol: p.rol, permisos: [...p.permisos] },
      200,
    );
  },
);
