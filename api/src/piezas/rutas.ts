// Componente `piezas`: rutas de escritura. Montadas en /api/piezas. La lectura de la ficha es de `consulta`.
// Cada ruta declara su permiso en `middleware` y sus esquemas en `request` y `responses` (salen en el OpenAPI).
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { Baja, IdEnRuta, Ok, PiezaCambios, PiezaCreada, PiezaNueva } from "@matp/esquemas";
import { transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { cambiarPieza, crearPieza, darDeBaja, restaurar } from "./servicio";

export const rutasPiezas = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "post",
      path: "/",
      tags: ["piezas"],
      summary: "Registra una pieza con sus identificadores (RF-01, RF-02, RF-03)",
      middleware: [requierePermiso("piezas", "crear")] as const,
      request: { body: { required: true, ...json(PiezaNueva) } },
      responses: {
        201: { description: "Creada", ...json(PiezaCreada) },
        ...respuestasDeError(400, 401, 403, 409, 422),
      },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearPieza(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/{id}",
      tags: ["piezas"],
      summary: "Edita la ficha (RF-01, RF-14)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(PiezaCambios) } },
      responses: { 200: { description: "Guardada", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const cambios = c.req.valid("json");
      await transaccion((tx) => cambiarPieza(tx, id, cambios, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/baja",
      tags: ["piezas"],
      summary: "Da de baja la pieza, con motivo (RF-13)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Baja) } },
      responses: { 200: { description: "Dada de baja", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const baja = c.req.valid("json");
      await transaccion((tx) => darDeBaja(tx, id, baja, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/restaurar",
      tags: ["piezas"],
      summary: "Restaura una pieza dada de baja (RF-13)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta },
      responses: { 200: { description: "Restaurada", ...json(Ok) }, ...respuestasDeError(401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => restaurar(tx, id, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
