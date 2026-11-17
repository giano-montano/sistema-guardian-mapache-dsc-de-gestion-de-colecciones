// Componente `ia` (RIA-01, RIA-02): montadas en /api/ia. Fuera del núcleo: si la IA no está habilitada o el proveedor
// falla, responde 503 y nada más se rompe (RNF-16). Extraer pide `piezas:editar` y buscar, `consulta:ver` (ERS);
// actualizar el índice, `configuracion:editar`; indexar la pieza recién guardada, `piezas:editar` (EI-03).
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  BusquedaSemantica,
  EstadoIndice,
  FiltroParecidas,
  IdEnRuta,
  PedidoExtraccion,
  PedidoNormalizacionIa,
  PedidoSugerencias,
  PiezaIndexada,
  ResultadoExtraccion,
  ResultadoNormalizacionIa,
  ResultadoParecidas,
  ResultadoSemantico,
  ResultadoSugerencias,
} from "@matp/esquemas";
import type { MiddlewareHandler } from "hono";
import { config } from "../config";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { actualizarIndice, estadoIndice, indexarPieza } from "./indice";
import { proveedor } from "./proveedores";
import {
  buscarPorSignificado,
  completarFicha,
  extraer,
  piezasParecidas,
  sugerirDesdeLaFicha,
  sugerirTerminos,
} from "./servicio";

/**
 * Registrar o editar una pieza: cualquiera de los dos permisos sirve y `requierePermiso` admite uno solo. Se elige el que
 * la persona tiene y se delega en `requierePermiso`, así la decisión y el cuerpo del 403 son siempre los de la ruta común.
 */
const crearOEditar: MiddlewareHandler<Entorno> = (c, next) =>
  requierePermiso("piezas", c.var.principal.permisos.has("piezas:crear") ? "crear" : "editar")(c, next);

export const rutasIa = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/extraccion",
      tags: ["ia"],
      summary: "Propone datos para la ficha a partir de un texto libre; no guarda nada (RIA-01)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(PedidoExtraccion) } },
      responses: {
        200: { description: "Propuestas", ...json(ResultadoExtraccion) },
        ...respuestasDeError(400, 401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { texto } = c.req.valid("json");
      const { motor, propuestas } = await extraer(id, texto, c.var.principal);
      return c.json({ motor, propuestas }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/normalizacion/sugerencias",
      tags: ["ia"],
      summary:
        "Propone el término del tesauro que corresponde a valores históricos sin coincidencia exacta; no aplica nada (EI-07)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { body: { required: true, ...json(PedidoNormalizacionIa) } },
      responses: {
        200: { description: "Términos propuestos", ...json(ResultadoNormalizacionIa) },
        ...respuestasDeError(400, 401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { campoId, valores } = c.req.valid("json");
      return c.json(await sugerirTerminos(campoId, valores, c.var.principal), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/ficha/sugerencias",
      tags: ["ia"],
      summary:
        "Completa los campos vacíos de la ficha desde el texto escrito en el formulario, con preguntas pertinentes; no guarda nada (EI-06)",
      middleware: [crearOEditar] as const,
      request: { body: { required: true, ...json(PedidoSugerencias) } },
      responses: {
        200: { description: "Propuestas y preguntas", ...json(ResultadoSugerencias) },
        ...respuestasDeError(400, 401, 403, 503),
      },
    }),
    async (c) => {
      const { texto, vacios } = c.req.valid("json");
      return c.json(await completarFicha(texto, vacios, c.var.principal), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/sugerencias",
      tags: ["ia"],
      summary: "Propone valores para los campos vacíos a partir de lo que la ficha ya dice; no guarda nada (EI-04)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta },
      responses: {
        200: { description: "Propuestas", ...json(ResultadoExtraccion) },
        ...respuestasDeError(401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(await sugerirDesdeLaFicha(id, c.var.principal), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/piezas/{id}/indice",
      tags: ["ia"],
      summary: "Indexa esta pieza para la búsqueda por significado; la SPA la pide al guardar (EI-03)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta },
      responses: {
        200: { description: "Resultado", ...json(PiezaIndexada) },
        ...respuestasDeError(401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(await indexarPieza(id, c.var.principal.usuarioId), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas/{id}/parecidas",
      tags: ["ia"],
      summary:
        "Las piezas más parecidas a esta, con su vector ya calculado y los permisos de la búsqueda normal (EI-02)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { params: IdEnRuta, query: FiltroParecidas },
      responses: {
        200: { description: "Piezas parecidas", ...json(ResultadoParecidas) },
        ...respuestasDeError(400, 401, 403, 404, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { limite, minimo } = c.req.valid("query");
      return c.json(await piezasParecidas(id, limite, minimo, c.var.principal), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/busqueda",
      tags: ["ia"],
      summary: "Busca piezas por el significado de la consulta, con los permisos de la búsqueda normal (RIA-02)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { query: BusquedaSemantica },
      responses: {
        200: { description: "Piezas", ...json(ResultadoSemantico) },
        ...respuestasDeError(400, 401, 403, 503),
      },
    }),
    async (c) => {
      const { q, limite, minimo, ...filtros } = c.req.valid("query");
      return c.json(await buscarPorSignificado(q, limite, c.var.principal, { minimo, filtros }), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/indice",
      tags: ["ia"],
      summary: "Cuántas piezas están en el índice semántico y cuántas faltan",
      middleware: [requierePermiso("configuracion", "ver")] as const,
      responses: { 200: { description: "Estado", ...json(EstadoIndice) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const ia = config.ia();
      const modelo = ia.habilitada ? proveedor().modeloEmbeddings : ia.modeloEmbeddings;
      return c.json({ habilitada: ia.habilitada, ...(await estadoIndice(modelo)) }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/indice",
      tags: ["ia"],
      summary: "Calcula los embeddings pendientes durante unos segundos y devuelve el avance (RIA-02)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      responses: { 200: { description: "Estado", ...json(EstadoIndice) }, ...respuestasDeError(401, 403, 503) },
    }),
    async (c) => {
      const { calculadas: _, ...estado } = await actualizarIndice(c.var.principal.usuarioId);
      return c.json({ habilitada: true, ...estado }, 200);
    },
  );
