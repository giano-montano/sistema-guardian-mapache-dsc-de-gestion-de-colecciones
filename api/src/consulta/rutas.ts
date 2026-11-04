// Componente `consulta`: búsqueda y ficha (RF-41, RF-42, RF-44, RNF-04). Solo lee: usa el pool, sin transacción.
// Montadas en /api/consulta.
//
// PROTOTIPO DE ARQUITECTURA: busca por código exacto (en cualquier formato), por texto, por estado y por los filtros de
// trabajo de `piezas` (sin código, incompletas, en curación: RF-06, RF-27, RF-40). Faltan los demás filtros por
// atributos y por tesauro, que incluyen a los términos específicos (RF-42, RF-43); la visibilidad de campos por rol
// (RF-57, RNF-08); y, en la ficha, fotos, documentos y datos de origen (RF-44).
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
      if (f.sinTipoId)
        agregar("not exists (select 1 from identificador i where i.pieza_id = p.id and i.tipo_id = $?)", f.sinTipoId);
      if (f.incompletas)
        condiciones.push(
          `${f.incompletas === "si" ? "" : "not "}exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id)`,
        );
      if (f.estadoId) agregar("p.estado_id = $?", f.estadoId);
      if (f.revision) agregar("p.revision = $?", f.revision);
      params.push(f.tamano, (f.pagina - 1) * f.tamano);

      const { rows } = await pool.query<Fila<typeof PiezaListada> & { total: number }>(
        `select p.id, p.denominacion, p.baja_en as "bajaEn", p.revision,
                (select etiqueta from valor_diccionario v where v.id = p.estado_id) as estado,
                exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id) as incompleta,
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
        `select p.id, p.denominacion, p.valores, p.condiciones_uso as "condicionesUso",
                uc.name as "creadoPor", p.creado_en as "creadoEn", um.name as "modificadoPor", p.modificado_en as "modificadoEn",
                p.baja_en as "bajaEn", p.baja_motivo as "bajaMotivo", p.revision, uv.name as "validadoPor",
                p.validado_en as "validadoEn",
                case when p.coleccion_id is not null
                     then json_build_object('id', p.coleccion_id, 'nombre', public.matp_ruta_coleccion(p.coleccion_id)) end as coleccion,
                (select json_build_object('id', r.id, 'nombre', r.nombre) from regimen_tenencia r where r.id = p.regimen_id) as regimen,
                (select json_build_object('id', v.id, 'nombre', v.etiqueta) from valor_diccionario v where v.id = p.estado_id) as estado,
                case when p.ubicacion_id is not null
                     then json_build_object('id', p.ubicacion_id, 'nombre', public.matp_ruta_ubicacion(p.ubicacion_id)) end as ubicacion,
                coalesce((select json_agg(json_build_object('id', i.id, 'tipoId', t.id, 'tipo', t.nombre, 'inmutable', t.inmutable,
                                                            'valorOriginal', i.valor_original, 'valorNormalizado', i.valor_normalizado)
                                          order by t.orden, i.id)
                            from identificador i join tipo_identificador t on t.id = i.tipo_id
                           where i.pieza_id = p.id), '[]') as identificadores,
                coalesce((select json_agg(json_build_object('campoId', a.campo_id, 'terminoId', a.termino_id, 'etiqueta', t.etiqueta,
                                                            'valorOriginal', a.valor_original) order by a.id)
                            from asignacion_termino a left join termino t on t.id = a.termino_id
                           where a.pieza_id = p.id), '[]') as terminos,
                coalesce((select json_agg(json_build_object('clave', f.clave, 'etiqueta', f.etiqueta) order by f.orden)
                            from pieza_faltante f where f.pieza_id = p.id), '[]') as faltantes,
                coalesce((select json_agg(json_build_object('anterior', va.etiqueta, 'nuevo', vn.etiqueta, 'motivo', h.motivo,
                                                            'usuario', u.name, 'en', h.en) order by h.en desc, h.id desc)
                            from historial_estado h
                            join valor_diccionario vn on vn.id = h.nuevo_id
                            left join valor_diccionario va on va.id = h.anterior_id
                            join "user" u on u.id = h.usuario_id
                           where h.pieza_id = p.id), '[]') as "historialEstado",
                coalesce((select json_agg(json_build_object('anterior', public.matp_ruta_ubicacion(h.anterior_id),
                                                            'nuevo', public.matp_ruta_ubicacion(h.nuevo_id),
                                                            'usuario', u.name, 'en', h.en) order by h.en desc, h.id desc)
                            from historial_ubicacion h join "user" u on u.id = h.usuario_id
                           where h.pieza_id = p.id), '[]') as "historialUbicacion"
           from pieza p
           join "user" uc on uc.id = p.creado_por
           join "user" um on um.id = p.modificado_por
           left join "user" uv on uv.id = p.validado_por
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
