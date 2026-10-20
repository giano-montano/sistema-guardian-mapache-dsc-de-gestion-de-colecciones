// Componente `consulta`: búsqueda y ficha (RF-41, RF-42, RF-44, RNF-04). Solo lee: usa el pool, sin transacción.
// Montadas en /api/consulta.
//
// PROTOTIPO DE ARQUITECTURA: busca por código exacto (en cualquier formato) y por texto. Faltan los filtros por
// atributos y por tesauro, que incluyen a los términos específicos (RF-42, RF-43); la visibilidad de campos por
// rol (RF-57, RNF-08); y, en la ficha, fotos, documentos, historiales y datos de origen (RF-44).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { FichaPieza, FiltrosPiezas, IdEnRuta, ListadoPiezas, PiezaListada } from "@matp/esquemas";
import { pool } from "../compartido/db";
import { normalizarCodigo } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";

// Las fechas salen de pg como Date y viajan como texto ISO en el JSON: por eso los tipos dicen string.
type Fila<T extends z.ZodType> = z.infer<T>;

export const rutasConsulta = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas",
      tags: ["consulta"],
      summary: "Busca piezas por código o por texto, paginado (RF-41, RF-42)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { query: FiltrosPiezas },
      responses: { 200: { description: "Resultados", ...json(ListadoPiezas) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => {
      const f = c.req.valid("query");
      if (f.estado === "bajas" && !c.var.principal.permisos.has("piezas:aprobar"))
        throw new ErrorDeNegocio(403, "No tienes permiso para ver las piezas dadas de baja");

      const condiciones = [f.estado === "bajas" ? "p.baja_en is not null" : "p.baja_en is null"];
      const params: unknown[] = [];
      const agregar = (sql: string, valor: unknown) => {
        params.push(valor);
        condiciones.push(sql.replaceAll("$?", `$${params.length}`));
      };
      // RNF-04 (3 s, D-27): usa identificador_valor_idx.
      if (f.codigo)
        agregar(
          "exists (select 1 from identificador i where i.pieza_id = p.id and i.valor_normalizado = $?)",
          normalizarCodigo(f.codigo),
        );
      if (f.texto) agregar("p.busqueda @@ websearch_to_tsquery('spanish', public.matp_unaccent($?))", f.texto);
      params.push(f.tamano, (f.pagina - 1) * f.tamano);

      const { rows } = await pool.query<Fila<typeof PiezaListada> & { total: number }>(
        `select p.id, p.denominacion, p.baja_en as "bajaEn",
                coalesce((select json_agg(json_build_object('tipo', t.nombre, 'valor', i.valor_original) order by t.id, i.id)
                            from identificador i join tipo_identificador t on t.id = i.tipo_id
                           where i.pieza_id = p.id), '[]') as identificadores,
                count(*) over () as total
           from pieza p
          where ${condiciones.join(" and ")}
          order by p.id desc
          limit $${params.length - 1} offset $${params.length}`,
        params,
      );
      return c.json(
        { pagina: f.pagina, tamano: f.tamano, total: rows[0]?.total ?? 0, items: rows.map(({ total: _, ...r }) => r) },
        200,
      );
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas/{id}",
      tags: ["consulta"],
      summary: "Ficha de una pieza (RF-44)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { params: IdEnRuta },
      responses: { 200: { description: "Ficha", ...json(FichaPieza) }, ...respuestasDeError(401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { rows } = await pool.query<Fila<typeof FichaPieza>>(
        `select p.id, p.denominacion, p.valores ->> 'descripcion' as descripcion,
                uc.name as "creadoPor", p.creado_en as "creadoEn", um.name as "modificadoPor", p.modificado_en as "modificadoEn",
                p.baja_en as "bajaEn", p.baja_motivo as "bajaMotivo",
                coalesce((select json_agg(json_build_object('id', i.id, 'tipo', t.nombre, 'valorOriginal', i.valor_original,
                                                            'valorNormalizado', i.valor_normalizado) order by t.id, i.id)
                            from identificador i join tipo_identificador t on t.id = i.tipo_id
                           where i.pieza_id = p.id), '[]') as identificadores
           from pieza p
           join "user" uc on uc.id = p.creado_por
           join "user" um on um.id = p.modificado_por
          where p.id = $1`,
        [id],
      );
      const ficha = rows[0];
      // Una pieza dada de baja solo la ve quien puede restaurarla; para los demás, no existe.
      if (!ficha || (ficha.bajaEn && !c.var.principal.permisos.has("piezas:aprobar")))
        throw new ErrorDeNegocio(404, "La pieza no existe");
      return c.json(ficha, 200);
    },
  );
