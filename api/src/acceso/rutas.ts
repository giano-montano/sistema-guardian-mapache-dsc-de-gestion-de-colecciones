// Componente `acceso`: rutas de usuarios, roles y visibilidad. Montadas en /api/acceso.
// Usuarios y roles piden el módulo `seguridad` (RF-51, RF-52); la visibilidad de campos, `configuracion:editar` (RF-57).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ContrasenaRestablecida,
  IdCreado,
  IdEnRuta,
  Ok,
  RolDatos,
  RolDetalle,
  Usuario,
  UsuarioCambios,
  UsuarioNuevo,
  Visibilidad,
} from "@matp/esquemas";
import { pool, transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { crearRol, editarRol, fijarVisibilidad, listarRoles } from "./roles";
import { cambiarUsuario, crearUsuario, restablecerContrasena } from "./usuarios";

const IdUsuario = z.object({ id: z.string() });

export const rutasAcceso = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/usuarios",
      tags: ["acceso"],
      summary: "Lista los usuarios (RF-51)",
      middleware: [requierePermiso("seguridad", "ver")] as const,
      responses: { 200: { description: "Usuarios", ...json(z.array(Usuario)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof Usuario>>(
        `select u.id, u.name as nombre, u.username as usuario, u.rol_id as "rolId", r.nombre as rol, u.activo
           from "user" u left join rol r on r.id = u.rol_id
          order by u.name`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/usuarios",
      tags: ["acceso"],
      summary: "Crea un usuario con su rol (RF-51)",
      middleware: [requierePermiso("seguridad", "crear")] as const,
      request: { body: { required: true, ...json(UsuarioNuevo) } },
      responses: {
        201: { description: "Creado", ...json(z.object({ id: z.string() })) },
        ...respuestasDeError(400, 401, 403, 409, 422),
      },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearUsuario(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/usuarios/{id}",
      tags: ["acceso"],
      summary: "Cambia el nombre, activa, desactiva o cambia el rol de un usuario (RF-51, RF-53)",
      middleware: [requierePermiso("seguridad", "editar")] as const,
      request: { params: IdUsuario, body: { required: true, ...json(UsuarioCambios) } },
      responses: { 200: { description: "Cambiado", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const cambios = c.req.valid("json");
      await transaccion((tx) => cambiarUsuario(tx, id, cambios, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/usuarios/{id}/contrasena",
      tags: ["acceso"],
      summary: "Le pone una contraseña nueva a un usuario y cierra sus sesiones (RF-51)",
      middleware: [requierePermiso("seguridad", "editar")] as const,
      request: { params: IdUsuario, body: { required: true, ...json(ContrasenaRestablecida) } },
      responses: { 200: { description: "Restablecida", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { contrasena } = c.req.valid("json");
      await transaccion((tx) => restablecerContrasena(tx, id, contrasena, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/roles",
      tags: ["acceso"],
      summary: "Los roles con sus permisos, lo que no ven y cuántos usuarios tienen (RF-52, RF-57)",
      middleware: [requierePermiso("seguridad", "ver")] as const,
      responses: { 200: { description: "Roles", ...json(z.array(RolDetalle)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => c.json(await listarRoles(), 200),
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/roles",
      tags: ["acceso"],
      summary: "Crea un rol con sus permisos por acción (RF-52)",
      middleware: [requierePermiso("seguridad", "crear")] as const,
      request: { body: { required: true, ...json(RolDatos) } },
      responses: { 201: { description: "Creado", ...json(IdCreado) }, ...respuestasDeError(400, 401, 403, 409) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearRol(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/roles/{id}",
      tags: ["acceso"],
      summary: "Cambia el nombre, la descripción y los permisos de un rol (RF-52, RF-53)",
      middleware: [requierePermiso("seguridad", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(RolDatos) } },
      responses: { 200: { description: "Guardado", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => editarRol(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/roles/{id}/visibilidad",
      tags: ["acceso"],
      summary: "Fija los campos, las fotos y los documentos que el rol no ve (RF-57)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Visibilidad) } },
      responses: { 200: { description: "Guardado", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { ocultos } = c.req.valid("json");
      await transaccion((tx) => fijarVisibilidad(tx, id, ocultos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
