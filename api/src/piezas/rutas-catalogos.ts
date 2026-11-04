// Componente `piezas`: catálogos de colecciones (RF-07, montadas en /api/colecciones) y de ubicaciones (RF-24, en
// /api/ubicaciones). Leerlos pide solo `consulta:ver`, porque arman la ficha. Las colecciones las mantiene quien tiene
// el permiso de colecciones; las ubicaciones, el administrador (RF-24 pide `configuracion`).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  Activacion,
  Coleccion,
  ColeccionDatos,
  IdCreado,
  IdEnRuta,
  Ok,
  Ubicacion,
  UbicacionDatos,
} from "@matp/esquemas";
import { pool, transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { cambiarActivo, cambiarColeccion, cambiarUbicacion, crearColeccion, crearUbicacion } from "./catalogos";

const ok = { 200: { description: "Guardado", ...json(Ok) } };
const creado = { 201: { description: "Creado", ...json(IdCreado) } };

export const rutasColecciones = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      tags: ["piezas"],
      summary: "Colecciones y subcolecciones, activas e inactivas, con su cantidad de piezas (RF-07)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Colecciones", ...json(z.array(Coleccion)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof Coleccion>>(
        `select c.id, c.nombre, public.matp_ruta_coleccion(c.id) as ruta, c.padre_id::int as "padreId", c.descripcion,
                c.regimen_id::int as "regimenId", c.condiciones_uso as "condicionesUso", c.activo,
                (select count(*)::int from pieza p where p.coleccion_id = c.id and p.baja_en is null) as piezas
           from coleccion c order by ruta`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/",
      tags: ["piezas"],
      summary: "Crea una colección o subcolección (RF-07)",
      middleware: [requierePermiso("colecciones", "crear")] as const,
      request: { body: { required: true, ...json(ColeccionDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearColeccion(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/{id}",
      tags: ["piezas"],
      summary: "Edita una colección (RF-07)",
      middleware: [requierePermiso("colecciones", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(ColeccionDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarColeccion(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/estado",
      tags: ["piezas"],
      summary: "Activa o desactiva una colección (RF-07)",
      middleware: [requierePermiso("colecciones", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => cambiarActivo(tx, "coleccion", id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );

export const rutasUbicaciones = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      tags: ["piezas"],
      summary: "Catálogo de ubicaciones, activas e inactivas, con su ruta completa (RF-24)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Ubicaciones", ...json(z.array(Ubicacion)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      // El orden sigue el árbol: cada ubicación después de su superior, y las hermanas por `orden` y nombre.
      const { rows } = await pool.query<z.infer<typeof Ubicacion>>(
        `with recursive arbol (id, camino) as (
           select id, array[orden::text || ':' || lower(nombre)] from ubicacion where padre_id is null
           union all
           select u.id, a.camino || (u.orden::text || ':' || lower(u.nombre)) from ubicacion u join arbol a on u.padre_id = a.id
         )
         select u.id, u.nombre, public.matp_ruta_ubicacion(u.id) as ruta, u.padre_id::int as "padreId", u.nivel,
                u.orden, u.activo,
                (select count(*)::int from pieza p where p.ubicacion_id = u.id and p.baja_en is null) as piezas
           from ubicacion u join arbol a on a.id = u.id
          order by a.camino`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/",
      tags: ["piezas"],
      summary: "Crea una ubicación: una sede, un ambiente o un nivel dentro de otra (RF-24)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(UbicacionDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearUbicacion(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/{id}",
      tags: ["piezas"],
      summary: "Edita una ubicación (RF-24)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(UbicacionDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarUbicacion(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/estado",
      tags: ["piezas"],
      summary: "Activa o desactiva una ubicación (RF-24)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => cambiarActivo(tx, "ubicacion", id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
