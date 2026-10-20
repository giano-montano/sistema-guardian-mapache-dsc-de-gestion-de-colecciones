// Componente `acceso`: rutas de usuarios y roles. Montadas en /api/acceso.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { Ok, Rol, Usuario, UsuarioCambios, UsuarioNuevo } from "@matp/esquemas";
import { pool, transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { cambiarUsuario, crearUsuario } from "./usuarios";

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
      summary: "Activa, desactiva o cambia el rol de un usuario (RF-51, RF-53)",
      middleware: [requierePermiso("seguridad", "editar")] as const,
      request: { params: z.object({ id: z.string() }), body: { required: true, ...json(UsuarioCambios) } },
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
      method: "get",
      path: "/roles",
      tags: ["acceso"],
      summary: "Lista los roles (RF-52)",
      middleware: [requierePermiso("seguridad", "ver")] as const,
      responses: { 200: { description: "Roles", ...json(z.array(Rol)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof Rol>>(`select id, nombre, descripcion from rol order by id`);
      return c.json(rows, 200);
    },
  );
