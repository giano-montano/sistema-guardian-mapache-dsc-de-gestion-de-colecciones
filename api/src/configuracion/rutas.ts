// Componente `configuracion` (RF-54, RF-55, RF-56, RF-58, RF-59). Montadas en /api/configuracion.
// Las lecturas del catálogo (campos, tipos de identificador, regímenes, institución) piden solo `consulta:ver`, que tiene
// todo rol que trabaja con piezas: arman la ficha y la interfaz. Cambiarlas exige el permiso de configuración.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  Activacion,
  CampoCambios,
  CampoFicha,
  CampoNuevo,
  IdCreado,
  IdEnRuta,
  Institucion,
  Ok,
  RegimenTenencia,
  RegimenTenenciaDatos,
  ReglasImportacion,
  TipoIdentificador,
  TipoIdentificadorConfig,
  TipoIdentificadorDatos,
} from "@matp/esquemas";
import { pool, transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import {
  activarCampo,
  activarRegimen,
  activarTipoIdentificador,
  cambiarCampo,
  cambiarInstitucion,
  cambiarRegimen,
  cambiarReglasImportacion,
  cambiarTipoIdentificador,
  crearCampo,
  crearRegimen,
  crearTipoIdentificador,
  leerInstitucion,
  leerReglasImportacion,
} from "./servicio";

const ok = { 200: { description: "Guardado", ...json(Ok) } };
const creado = { 201: { description: "Creado", ...json(IdCreado) } };

export const rutasConfiguracion = new OpenAPIHono<Entorno>()
  // ---------------------------------------------------------------- tipos de identificador (RF-55)
  .openapi(
    createRoute({
      method: "get",
      path: "/tipos-identificador",
      tags: ["configuracion"],
      summary: "Tipos de identificador activos",
      responses: { 200: { description: "Tipos", ...json(z.array(TipoIdentificador)) }, ...respuestasDeError(401) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof TipoIdentificador>>(
        `select id, nombre, unico, inmutable from tipo_identificador where activo order by orden, id`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/tipos-identificador/reglas",
      tags: ["configuracion"],
      summary: "Todos los tipos de identificador, con sus reglas y los regímenes en que aplican (RF-55)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: {
        200: { description: "Tipos", ...json(z.array(TipoIdentificadorConfig)) },
        ...respuestasDeError(401, 403),
      },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof TipoIdentificadorConfig>>(
        `select t.id, t.nombre, t.unico, t.correlativo, t.inmutable, t.formato, t.formato_etiqueta as "formatoEtiqueta",
                t.activo,
                array(select regimen_id::int from tipo_identificador_regimen where tipo_id = t.id order by regimen_id) as "regimenIds"
           from tipo_identificador t order by t.orden, t.id`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tipos-identificador",
      tags: ["configuracion"],
      summary: "Crea un tipo de identificador con sus reglas (RF-55)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(TipoIdentificadorDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearTipoIdentificador(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/tipos-identificador/{id}",
      tags: ["configuracion"],
      summary: "Cambia las reglas de un tipo de identificador (RF-55)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(TipoIdentificadorDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarTipoIdentificador(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tipos-identificador/{id}/estado",
      tags: ["configuracion"],
      summary: "Activa o desactiva un tipo de identificador (RF-55)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarTipoIdentificador(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- regímenes de tenencia (RF-56)
  .openapi(
    createRoute({
      method: "get",
      path: "/regimenes",
      tags: ["configuracion"],
      summary: "Regímenes de tenencia, con los tipos de identificador que admiten (RF-56)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: {
        200: { description: "Regímenes", ...json(z.array(RegimenTenencia)) },
        ...respuestasDeError(401, 403),
      },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof RegimenTenencia>>(
        `select r.id, r.nombre, r.descripcion, r.activo,
                array(select tipo_id::int from tipo_identificador_regimen where regimen_id = r.id order by tipo_id) as "tipoIdentificadorIds"
           from regimen_tenencia r order by r.orden, r.id`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/regimenes",
      tags: ["configuracion"],
      summary: "Crea un régimen de tenencia (RF-56)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(RegimenTenenciaDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearRegimen(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/regimenes/{id}",
      tags: ["configuracion"],
      summary: "Cambia un régimen de tenencia y los identificadores que admite (RF-56)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(RegimenTenenciaDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarRegimen(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/regimenes/{id}/estado",
      tags: ["configuracion"],
      summary: "Activa o desactiva un régimen de tenencia (RF-56)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarRegimen(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- catálogo de campos (RF-54)
  .openapi(
    createRoute({
      method: "get",
      path: "/campos",
      tags: ["configuracion"],
      summary: "Catálogo de campos de la ficha, en el orden del formulario (RF-54)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Campos", ...json(z.array(CampoFicha)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof CampoFicha>>(
        `select id, clave, etiqueta, tipo, grupo, orden, obligatorio, es_base as "esBase", activo,
                tesauro_id as "tesauroId", diccionario_id as "diccionarioId"
           from campo_ficha order by orden, id`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/campos",
      tags: ["configuracion"],
      summary: "Agrega un campo adicional a la ficha (RF-54)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(CampoNuevo) } },
      responses: {
        201: { description: "Creado", ...json(z.object({ id: z.number(), clave: z.string() })) },
        ...respuestasDeError(400, 401, 403, 409),
      },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const campo = await transaccion((tx) => crearCampo(tx, datos, c.var.principal.usuarioId));
      return c.json(campo, 201);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/campos/{id}",
      tags: ["configuracion"],
      summary: "Ajusta la etiqueta, el grupo, el orden o la obligatoriedad de un campo (RF-54)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(CampoCambios) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const cambios = c.req.valid("json");
      await transaccion((tx) => cambiarCampo(tx, id, cambios, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/campos/{id}/estado",
      tags: ["configuracion"],
      summary: "Activa o desactiva un campo adicional; los campos base no se desactivan (RF-54)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarCampo(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- reglas de importación (RF-58)
  .openapi(
    createRoute({
      method: "get",
      path: "/reglas-importacion",
      tags: ["configuracion"],
      summary: "Si las cargas requieren aprobación, quién aprueba y cómo se detectan duplicados (RF-58)",
      middleware: [requierePermiso("configuracion", "ver")] as const,
      responses: { 200: { description: "Reglas", ...json(ReglasImportacion) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => c.json(await leerReglasImportacion(pool), 200),
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/reglas-importacion",
      tags: ["configuracion"],
      summary: "Cambia las reglas de importación; la siguiente carga las aplica (RF-58)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { body: { required: true, ...json(ReglasImportacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarReglasImportacion(tx, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- institución (RF-59)
  .openapi(
    createRoute({
      method: "get",
      path: "/institucion",
      tags: ["configuracion"],
      summary: "Datos de la institución que aparecen en la interfaz y los reportes (RF-59)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Institución", ...json(Institucion) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => c.json(await leerInstitucion(pool), 200),
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/institucion",
      tags: ["configuracion"],
      summary: "Cambia los datos de la institución (RF-59)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { body: { required: true, ...json(Institucion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarInstitucion(tx, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
