// Componente `adjuntos` (RF-10, RF-11, RF-59, RNF-12): montadas en /api/adjuntos. Ningún archivo pasa por aquí: estas
// rutas firman URL de subida y de lectura y registran las referencias (A-03). Verlos pide `consulta:ver`; cambiarlos,
// `piezas:editar` (el logo, `configuracion:editar`).
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  AdjuntoCambios,
  AdjuntoNuevo,
  AdjuntosDePieza,
  IdCreado,
  IdEnRuta,
  Logo,
  LogoNuevo,
  Ok,
  OrdenFotos,
  Retiro,
  RutaAdjunto,
  SubidaFirmada,
  SubidaLogo,
  SubidaPedida,
  UrlDeSubida,
} from "@matp/esquemas";
import { pool, transaccion } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import {
  cambiarAdjunto,
  fijarLogo,
  leerLogo,
  listarAdjuntos,
  marcarPrincipal,
  ordenarFotos,
  pedirSubida,
  pedirSubidaLogo,
  registrarAdjunto,
  retirarAdjunto,
} from "./servicio";

const ok = { 200: { description: "Guardado", ...json(Ok) } };

/** RF-57: las fotos o los documentos que el rol no ve tampoco los cambia; para él no existen. */
function exigirVisible(ocultos: ReadonlySet<string>, clase: string | undefined) {
  if (clase === "foto" && ocultos.has("fotos")) throw new ErrorDeNegocio(404, "La foto no existe");
  if (clase === "documento" && ocultos.has("documentos")) throw new ErrorDeNegocio(404, "El documento no existe");
}

/** La clase de un adjunto de la pieza, para `exigirVisible`. Si no existe, el servicio da el 404. */
async function claseDe(piezaId: number, adjuntoId: number) {
  const { rows } = await pool.query<{ clase: string }>(`select clase from adjunto where id = $1 and pieza_id = $2`, [
    adjuntoId,
    piezaId,
  ]);
  return rows[0]?.clase;
}

export const rutasAdjuntos = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas/{id}",
      tags: ["adjuntos"],
      summary: "Fotos y documentos vigentes de la pieza, con URL de lectura de corta vida (RF-10, RF-11, A-03)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { params: IdEnRuta },
      responses: {
        200: { description: "Adjuntos", ...json(AdjuntosDePieza) },
        ...respuestasDeError(401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      // Como la ficha: una pieza dada de baja solo la ve quien puede restaurarla.
      const { rows } = await pool.query<{ baja: boolean }>(
        `select baja_en is not null as baja from pieza where id = $1`,
        [id],
      );
      if (!rows[0] || (rows[0].baja && !c.var.principal.permisos.has("piezas:aprobar")))
        throw new ErrorDeNegocio(404, "La pieza no existe");
      return c.json(await listarAdjuntos(pool, id, c.var.principal.ocultos), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/subidas",
      tags: ["adjuntos"],
      summary: "Firma la subida directa al bucket de una foto (y su miniatura) o de un documento (RNF-12)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(SubidaPedida) } },
      responses: {
        200: { description: "URL de subida", ...json(SubidaFirmada) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      exigirVisible(c.var.principal.ocultos, datos.clase);
      return c.json(await pedirSubida(pool, id, datos), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}",
      tags: ["adjuntos"],
      summary: "Registra una foto o un documento ya subido al bucket (RF-10, RF-11)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(AdjuntoNuevo) } },
      responses: {
        201: { description: "Registrado", ...json(IdCreado) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      exigirVisible(c.var.principal.ocultos, datos.clase);
      const adjuntoId = await transaccion((tx) => registrarAdjunto(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ id: adjuntoId }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/piezas/{id}/{adjuntoId}",
      tags: ["adjuntos"],
      summary: "Cambia el tipo, la fecha o la descripción de un adjunto (RF-10, RF-11)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: RutaAdjunto, body: { required: true, ...json(AdjuntoCambios) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id, adjuntoId } = c.req.valid("param");
      const cambios = c.req.valid("json");
      exigirVisible(c.var.principal.ocultos, await claseDe(id, adjuntoId));
      await transaccion((tx) => cambiarAdjunto(tx, id, adjuntoId, cambios, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/piezas/{id}/orden",
      tags: ["adjuntos"],
      summary: "Reordena las fotos de la pieza (RF-10)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(OrdenFotos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { ids } = c.req.valid("json");
      exigirVisible(c.var.principal.ocultos, "foto");
      await transaccion((tx) => ordenarFotos(tx, id, ids, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/{adjuntoId}/principal",
      tags: ["adjuntos"],
      summary: "Elige la imagen principal de la pieza (RF-10)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: RutaAdjunto },
      responses: { ...ok, ...respuestasDeError(401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id, adjuntoId } = c.req.valid("param");
      exigirVisible(c.var.principal.ocultos, "foto");
      await transaccion((tx) => marcarPrincipal(tx, id, adjuntoId, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/{adjuntoId}/retiro",
      tags: ["adjuntos"],
      summary: "Retira una foto o un documento, con motivo; el archivo se conserva (RF-10, RF-11)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: RutaAdjunto, body: { required: true, ...json(Retiro) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id, adjuntoId } = c.req.valid("param");
      const { motivo } = c.req.valid("json");
      exigirVisible(c.var.principal.ocultos, await claseDe(id, adjuntoId));
      await transaccion((tx) => retirarAdjunto(tx, id, adjuntoId, motivo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- logo de la institución (RF-59)
  .openapi(
    createRoute({
      method: "get",
      path: "/institucion/logo",
      tags: ["adjuntos"],
      summary: "URL de lectura del logo de la institución, o null si no hay (RF-59)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Logo", ...json(Logo) }, ...respuestasDeError(401, 403, 503) },
    }),
    async (c) => c.json(await leerLogo(pool), 200),
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/institucion/logo/subida",
      tags: ["adjuntos"],
      summary: "Firma la subida del logo de la institución (RF-59)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { body: { required: true, ...json(SubidaLogo) } },
      responses: {
        200: { description: "URL de subida", ...json(UrlDeSubida) },
        ...respuestasDeError(400, 401, 403, 422, 503),
      },
    }),
    async (c) => c.json(await pedirSubidaLogo(c.req.valid("json")), 200),
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/institucion/logo",
      tags: ["adjuntos"],
      summary: "Fija el logo de la institución, ya subido al bucket (RF-59)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { body: { required: true, ...json(LogoNuevo) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 422) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      await transaccion((tx) => fijarLogo(tx, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
