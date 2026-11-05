// Componente `consulta`: búsqueda y ficha (RF-41 a RF-44, RNF-04). Solo lee: usa el pool, sin transacción.
// Montadas en /api/consulta.
//
// Busca por código exacto (en cualquier formato), por texto, por estado, por los filtros de trabajo de `piezas` (sin
// código, incompletas, en curación: RF-06, RF-27, RF-40), por colección y ubicación con sus dependientes, por régimen y
// por cualquier campo de la ficha, con los términos específicos (RF-42, RF-43, `filtros.ts`). La visibilidad por rol
// (RF-57, RNF-08) llega en `principal.ocultos` y se aplica aquí y en `visibilidad.ts`. Las fotos y los documentos de la ficha los sirve
// `adjuntos`; los datos de origen llegan con `importacion` (RF-44).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { FichaPieza, FiltrosPiezas, IdEnRuta, ListadoPiezas, ResumenCatalogo } from "@matp/esquemas";
import { pool } from "../compartido/db";
import { buscarPiezas, resumirCatalogo } from "./servicio";
import { ocultarEnFicha } from "./visibilidad";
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
      path: "/resumen",
      tags: ["consulta"],
      summary:
        "El estado del catálogo y lo que espera trabajo, para Inicio y los contadores del menú (RF-06, RF-27, RF-40)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      responses: { 200: { description: "Resumen", ...json(ResumenCatalogo) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => c.json(await resumirCatalogo(c.var.principal), 200),
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/piezas",
      tags: ["consulta"],
      summary: "Busca piezas por código, texto y atributos combinados, paginado (RF-41 a RF-43)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { query: FiltrosPiezas },
      responses: { 200: { description: "Resultados", ...json(ListadoPiezas) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => c.json(await buscarPiezas(c.req.valid("query"), c.var.principal), 200),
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
      const { ocultos } = c.var.principal;
      const { rows } = await pool.query<Fila<typeof FichaPieza>>(
        `select p.id, p.denominacion, p.valores - $2::text[] as valores, p.condiciones_uso as "condicionesUso",
                uc.name as "creadoPor", p.creado_en as "creadoEn", um.name as "modificadoPor", p.modificado_en as "modificadoEn",
                p.baja_en as "bajaEn", p.baja_motivo as "bajaMotivo", p.revision, uv.name as "validadoPor", p.datos_origen as origen,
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
                           where a.pieza_id = p.id
                             and a.campo_id not in (select id from campo_ficha where clave = any($2::text[]))), '[]') as terminos,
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
        [id, [...ocultos]],
      );
      const ficha = rows[0];
      // Una pieza dada de baja solo la ve quien puede restaurarla; para los demás, no existe.
      if (!ficha || (ficha.bajaEn && !c.var.principal.permisos.has("piezas:aprobar")))
        throw new ErrorDeNegocio(404, "La pieza no existe");
      return c.json(ocultarEnFicha(ficha, ocultos), 200);
    },
  );
