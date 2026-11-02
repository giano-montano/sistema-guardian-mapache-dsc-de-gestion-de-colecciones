// Componente `importacion` (RF-28 a RF-39): montadas en /api/importacion. Ver pide `importacion:ver`; cargar y procesar,
// `importacion:crear`; editar plantillas, `importacion:editar`; decidir duplicados y cancelar, `importacion:aprobar`;
// aprobar y aplicar, el permiso que diga la regla de importación (RF-36, RF-58).
import { randomUUID } from "node:crypto";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  Avance,
  Conteos,
  DecisionFila,
  DetalleFila,
  FiltrosFilas,
  FiltrosLotes,
  IdCreado,
  IdEnRuta,
  ListadoFilas,
  ListadoLotes,
  Lote,
  LoteNuevo,
  Ok,
  type Permiso,
  Plantilla,
  PlantillaDatos,
  Procesamiento,
  ReporteErrores,
  SubidaExcel,
  UrlDeSubida,
} from "@matp/esquemas";
import { config } from "../config";
import { pool, transaccion } from "../compartido/db";
import { leerHoja } from "../compartido/hoja";
import { firmador } from "../compartido/medios";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno, Principal } from "../http/tipos";
import { aplicarBloques, aprobarLote, avance, cancelarLote, decidirFila, permisoParaAplicar } from "./aplicar";
import { detalleFila, listarFilas, listarLotes, obtenerLote, reporteErrores } from "./consulta";
import { crearLote, procesarLote } from "./lotes";
import { crearPlantilla, editarPlantilla, listarPlantillas } from "./plantillas";

/** Los Excel que se importan van al prefijo imports/, que el ciclo de vida del bucket borra a los 7 días (A-03). */
const EXTENSION: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
};
const CLAVE_EXCEL = /^imports\/piezas\/[0-9a-f-]{36}\.(xlsx|xls)$/;

const IdLote = z.object({ id: z.uuid() });
const RutaFila = z.object({ id: z.uuid(), numero: z.coerce.number().int().min(2) });
const ok = { 200: { description: "Guardado", ...json(Ok) } };

async function exigirPermisoDeAplicar(principal: Principal) {
  const permiso = await permisoParaAplicar(pool);
  if (!principal.permisos.has(permiso as Permiso))
    throw new ErrorDeNegocio(403, "No tienes el permiso que aprueba las cargas según la regla configurada");
}

export const rutasImportacion = new OpenAPIHono<Entorno>()
  // ---------------------------------------------------------------- carga (RF-28)
  .openapi(
    createRoute({
      method: "post",
      path: "/subida",
      tags: ["importacion"],
      summary: "Firma la subida directa al bucket del Excel que se va a importar (RF-28)",
      middleware: [requierePermiso("importacion", "crear")] as const,
      request: { body: { required: true, ...json(SubidaExcel) } },
      responses: {
        200: { description: "URL de subida", ...json(UrlDeSubida) },
        ...respuestasDeError(400, 401, 403, 422, 503),
      },
    }),
    async (c) => {
      const { tipoContenido, bytes } = c.req.valid("json");
      if (bytes > config.medios.maxBytes)
        throw new ErrorDeNegocio(
          422,
          `El archivo pesa más de ${config.medios.maxBytes / 1_000_000} MB, el máximo permitido`,
        );
      const clave = `imports/piezas/${randomUUID()}.${EXTENSION[tipoContenido]}`;
      return c.json(await firmador().subida(clave, tipoContenido, bytes), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes",
      tags: ["importacion"],
      summary: "Crea el lote con el Excel subido: lee la hoja y guarda sus filas tal cual (RF-28)",
      middleware: [requierePermiso("importacion", "crear")] as const,
      request: { body: { required: true, ...json(LoteNuevo) } },
      responses: {
        201: { description: "Creado", ...json(z.object({ id: z.string() })) },
        ...respuestasDeError(400, 401, 403, 422, 503),
      },
    }),
    async (c) => {
      const { clave, nombreArchivo } = c.req.valid("json");
      if (!CLAVE_EXCEL.test(clave))
        throw new ErrorDeNegocio(422, "La clave del archivo no es válida: vuelve a subirlo");
      // La API lee el archivo desde el bucket y lo parsea en un worker_thread (guía §1): no viaja en el request.
      const filas = await leerHoja(await firmador().descarga(clave, config.medios.maxBytes));
      const id = await transaccion((tx) => crearLote(tx, filas, clave, nombreArchivo, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  // ---------------------------------------------------------------- bitácora (RF-39)
  .openapi(
    createRoute({
      method: "get",
      path: "/lotes",
      tags: ["importacion"],
      summary: "Bitácora de cargas: cada lote con su archivo, usuario, plantilla, aprobación y resultados (RF-39)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { query: FiltrosLotes },
      responses: { 200: { description: "Lotes", ...json(ListadoLotes) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { pagina, tamano } = c.req.valid("query");
      return c.json(await listarLotes(pagina, tamano), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/lotes/{id}",
      tags: ["importacion"],
      summary: "Un lote, con sus encabezados, su mapeo y la plantilla sugerida",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote },
      responses: { 200: { description: "Lote", ...json(Lote) }, ...respuestasDeError(401, 403, 404) },
    }),
    async (c) => c.json(await obtenerLote(c.req.valid("param").id), 200),
  )
  // ---------------------------------------------------------------- procesar (RF-29 a RF-34)
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes/{id}/procesar",
      tags: ["importacion"],
      summary: "Mapea, valida, normaliza y clasifica las filas; se puede repetir con otro mapeo antes de aprobar",
      middleware: [requierePermiso("importacion", "crear")] as const,
      request: { params: IdLote, body: { required: true, ...json(Procesamiento) } },
      responses: {
        200: { description: "Filas por categoría", ...json(Conteos) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      return c.json(await transaccion((tx) => procesarLote(tx, id, datos, c.var.principal.usuarioId)), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/lotes/{id}/filas",
      tags: ["importacion"],
      summary: "Las filas del lote, por categoría (RF-34)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote, query: FiltrosFilas },
      responses: { 200: { description: "Filas", ...json(ListadoFilas) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => c.json(await listarFilas(c.req.valid("param").id, c.req.valid("query"), c.var.principal.ocultos), 200),
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/lotes/{id}/filas/{numero}",
      tags: ["importacion"],
      summary: "Una fila: sus datos de origen y qué cambiaría en la pieza, campo por campo (RF-35, RF-37)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: RutaFila },
      responses: { 200: { description: "Fila", ...json(DetalleFila) }, ...respuestasDeError(401, 403, 404) },
    }),
    async (c) => {
      const { id, numero } = c.req.valid("param");
      return c.json(await detalleFila(id, numero, c.var.principal.ocultos), 200);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/lotes/{id}/filas/{numero}/decision",
      tags: ["importacion"],
      summary: "Decide un posible duplicado o un conflicto: crear, actualizar una pieza candidata o descartar (RF-33)",
      middleware: [requierePermiso("importacion", "aprobar")] as const,
      request: { params: RutaFila, body: { required: true, ...json(DecisionFila) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id, numero } = c.req.valid("param");
      const { decision, piezaId } = c.req.valid("json");
      await transaccion((tx) => decidirFila(tx, id, numero, decision, piezaId, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- aprobar, aplicar y cancelar (RF-36)
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes/{id}/aprobar",
      tags: ["importacion"],
      summary: "Aprueba el lote y aplica el primer tramo; el resto se aplica con /aplicar (RF-36)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote },
      responses: { 200: { description: "Avance", ...json(Avance) }, ...respuestasDeError(401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => aprobarLote(tx, id, c.var.principal));
      return c.json(await aplicarBloques(id, c.var.principal.usuarioId), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes/{id}/aplicar",
      tags: ["importacion"],
      summary: "Sigue aplicando un lote aprobado por unos segundos y devuelve el avance; retoma un lote cortado",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote },
      responses: { 200: { description: "Avance", ...json(Avance) }, ...respuestasDeError(401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await exigirPermisoDeAplicar(c.var.principal);
      return c.json(await aplicarBloques(id, c.var.principal.usuarioId), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/lotes/{id}/avance",
      tags: ["importacion"],
      summary: "Cuántas filas se aplicaron y cuántas faltan",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote },
      responses: { 200: { description: "Avance", ...json(Avance) }, ...respuestasDeError(401, 403, 404) },
    }),
    async (c) => c.json(await avance(c.req.valid("param").id), 200),
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes/{id}/cancelar",
      tags: ["importacion"],
      summary: "Cancela el lote antes de aplicarlo: ninguna pieza cambia (RF-36)",
      middleware: [requierePermiso("importacion", "aprobar")] as const,
      request: { params: IdLote },
      responses: { ...ok, ...respuestasDeError(401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => cancelarLote(tx, id, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/lotes/{id}/reporte",
      tags: ["importacion"],
      summary: "Genera el reporte de errores en Excel y devuelve la URL para descargarlo (RF-38)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      request: { params: IdLote },
      responses: { 200: { description: "Reporte", ...json(ReporteErrores) }, ...respuestasDeError(401, 403, 404, 503) },
    }),
    async (c) => c.json(await reporteErrores(c.req.valid("param").id), 200),
  )
  // ---------------------------------------------------------------- plantillas (RF-29)
  .openapi(
    createRoute({
      method: "get",
      path: "/plantillas",
      tags: ["importacion"],
      summary: "Plantillas de mapeo (RF-29)",
      middleware: [requierePermiso("importacion", "ver")] as const,
      responses: { 200: { description: "Plantillas", ...json(z.array(Plantilla)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => c.json(await listarPlantillas(), 200),
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/plantillas",
      tags: ["importacion"],
      summary: "Guarda un mapeo como plantilla reutilizable (RF-29)",
      middleware: [requierePermiso("importacion", "crear")] as const,
      request: { body: { required: true, ...json(PlantillaDatos) } },
      responses: { 201: { description: "Creada", ...json(IdCreado) }, ...respuestasDeError(400, 401, 403, 409) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearPlantilla(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/plantillas/{id}",
      tags: ["importacion"],
      summary: "Cambia una plantilla de mapeo (RF-29)",
      middleware: [requierePermiso("importacion", "editar")] as const,
      request: {
        params: IdEnRuta,
        body: { required: true, ...json(PlantillaDatos.extend({ activo: z.boolean().optional() })) },
      },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => editarPlantilla(tx, id, c.req.valid("json"), c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
