// Componente `auditoria`: la consulta (RNF-11). Montadas en /api/auditoria. Toda la auditoría pide `seguridad:ver`;
// el historial de una pieza, `piezas:aprobar`, y no muestra lo que el rol no ve (RF-57).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  FiltrosAuditoria,
  FiltrosExportarAuditoria,
  IdEnRuta,
  ListadoAuditoria,
  RegistroAuditoria,
} from "@matp/esquemas";
import { pool } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { aCsv, descargarPorPartes, TIPO } from "../compartido/descargas";
import { buscarAuditoria, filasDeAuditoria, historialDePieza } from "./consulta";

const COLUMNAS_CSV = [
  "Fecha (UTC)",
  "Usuario",
  "Registro",
  "Id",
  "Operación",
  "Motivo",
  "Valor anterior",
  "Valor nuevo",
];

export const rutasAuditoria = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/exportar",
      tags: ["auditoria"],
      summary: "Descarga en CSV la auditoría, con los mismos filtros, en streaming (RNF-11)",
      middleware: [requierePermiso("seguridad", "exportar")] as const,
      request: { query: FiltrosExportarAuditoria },
      responses: {
        200: { description: "Archivo", content: { "text/csv": { schema: z.string() } } },
        ...respuestasDeError(400, 401, 403),
      },
    }),
    (c) => {
      const partes = aCsv(COLUMNAS_CSV, filasDeAuditoria(c.req.valid("query")));
      return descargarPorPartes(c, partes, TIPO.csv, `Auditoría ${new Date().toISOString().slice(0, 10)}.csv`);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      tags: ["auditoria"],
      summary: "La auditoría, paginada y filtrable por entidad, registro, usuario, operación y fechas (RNF-11)",
      middleware: [requierePermiso("seguridad", "ver")] as const,
      request: { query: FiltrosAuditoria },
      responses: { 200: { description: "Registros", ...json(ListadoAuditoria) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => c.json(await buscarAuditoria(c.req.valid("query")), 200),
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas/{id}",
      tags: ["auditoria"],
      summary: "El historial de cambios de una pieza (RNF-11)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta },
      responses: {
        200: { description: "Historial", ...json(z.array(RegistroAuditoria)) },
        ...respuestasDeError(401, 403, 404),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { rowCount } = await pool.query(`select 1 from pieza where id = $1`, [id]);
      if (!rowCount) throw new ErrorDeNegocio(404, "La pieza no existe");
      return c.json(await historialDePieza(id, c.var.principal.ocultos), 200);
    },
  );
