// Componente `vocabularios` (RF-15 a RF-21). Montadas en /api/vocabularios.
// Leer tesauros, términos y diccionarios pide `consulta:ver`, porque arman los formularios de la ficha. Administrarlos
// pide el permiso de configuración (ERS, CU-10 a CU-13), y normalizar valores históricos, el de editar piezas (CU-15).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  Activacion,
  BusquedaTermino,
  Diccionario,
  DiccionarioNuevo,
  FiltroNormalizacion,
  FiltroTerminos,
  IdCreado,
  IdEnRuta,
  ImportacionTesauro,
  ListadoValoresHistoricos,
  Normalizacion,
  Ok,
  ResultadoImportacion,
  SubidaHoja,
  Termino,
  TerminoDatos,
  TerminoEncontrado,
  Tesauro,
  TesauroDatos,
  UrlDeSubida,
  ValorDiccionarioDatos,
} from "@matp/esquemas";
import { randomUUID } from "node:crypto";
import { config } from "../config";
import { leerHoja } from "../compartido/hoja";
import { firmador } from "../compartido/medios";
import { pool, transaccion } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import {
  activarTermino,
  activarTesauro,
  activarValor,
  agregarValor,
  campoConTesauro,
  cambiarTermino,
  cambiarTesauro,
  cambiarValor,
  crearDiccionario,
  crearTermino,
  crearTesauro,
  eliminarTermino,
  normalizar,
} from "./servicio";
import { importarTesauro } from "./importacion";

const ok = { 200: { description: "Guardado", ...json(Ok) } };
const creado = { 201: { description: "Creado", ...json(IdCreado) } };
const leer = requierePermiso("consulta", "ver");

async function tesauroExiste(id: number) {
  const { rowCount } = await pool.query(`select 1 from tesauro where id = $1`, [id]);
  if (!rowCount) throw new ErrorDeNegocio(404, "El tesauro no existe");
}

/** Las hojas que se importan van al prefijo imports/, que el ciclo de vida del bucket borra a los 7 días (A-03). */
const EXTENSION_HOJA: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "text/csv": "csv",
};
const CLAVE_HOJA = /^imports\/tesauros\/[0-9a-f-]{36}\.(xlsx|xls|csv)$/;

export const rutasVocabularios = new OpenAPIHono<Entorno>()
  // ---------------------------------------------------------------- importación de tesauros (RF-17)
  .openapi(
    createRoute({
      method: "post",
      path: "/tesauros/{id}/importacion/subida",
      tags: ["vocabularios"],
      summary: "Firma la subida al bucket de la hoja con los términos que se van a importar (RF-17)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(SubidaHoja) } },
      responses: {
        200: { description: "URL de subida", ...json(UrlDeSubida) },
        ...respuestasDeError(400, 401, 403, 404, 422, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { tipoContenido, bytes } = c.req.valid("json");
      await tesauroExiste(id);
      if (bytes > config.medios.maxBytes)
        throw new ErrorDeNegocio(
          422,
          `El archivo pesa más de ${config.medios.maxBytes / 1_000_000} MB, el máximo permitido`,
        );
      const clave = `imports/tesauros/${randomUUID()}.${EXTENSION_HOJA[tipoContenido]}`;
      return c.json(await firmador().subida(clave, tipoContenido, bytes), 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tesauros/{id}/importacion",
      tags: ["vocabularios"],
      summary:
        "Importa los términos de la hoja subida, con su jerarquía y sinónimos; si una fila falla, no carga nada (RF-17)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(ImportacionTesauro) } },
      responses: {
        200: { description: "Importado", ...json(ResultadoImportacion) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422, 503),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { clave, nombreArchivo } = c.req.valid("json");
      if (!CLAVE_HOJA.test(clave)) throw new ErrorDeNegocio(422, "La clave del archivo no es válida: vuelve a subirlo");
      await tesauroExiste(id);
      // La API lee la hoja desde el bucket y la parsea en un worker_thread (guía §1): el archivo no viaja en el request.
      const filas = await leerHoja(await firmador().descarga(clave, config.medios.maxBytes));
      const resultado = await transaccion((tx) =>
        importarTesauro(tx, id, filas, nombreArchivo, c.var.principal.usuarioId),
      );
      return c.json(resultado, 200);
    },
  )
  // ---------------------------------------------------------------- tesauros (RF-15)
  .openapi(
    createRoute({
      method: "get",
      path: "/tesauros",
      tags: ["vocabularios"],
      summary: "Tesauros, con cuántos términos tiene cada uno (RF-15)",
      middleware: [leer] as const,
      responses: { 200: { description: "Tesauros", ...json(z.array(Tesauro)) }, ...respuestasDeError(401, 403) },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof Tesauro>>(
        `select t.id, t.nombre, t.fuente, t.version, t.activo,
                (select count(*)::int from termino x where x.tesauro_id = t.id) as terminos
           from tesauro t order by t.nombre`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tesauros",
      tags: ["vocabularios"],
      summary: "Crea un tesauro (RF-15)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(TesauroDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearTesauro(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/tesauros/{id}",
      tags: ["vocabularios"],
      summary: "Edita el nombre, la fuente o la versión de un tesauro (RF-15)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(TesauroDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarTesauro(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tesauros/{id}/estado",
      tags: ["vocabularios"],
      summary: "Activa o desactiva un tesauro (RF-15)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarTesauro(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- términos (RF-16, RF-19, RF-20)
  .openapi(
    createRoute({
      method: "get",
      path: "/tesauros/{id}/terminos",
      tags: ["vocabularios"],
      summary: "Un nivel de la jerarquía: los términos de primer nivel o los específicos de uno (RF-16)",
      middleware: [leer] as const,
      request: { params: IdEnRuta, query: FiltroTerminos },
      responses: {
        200: { description: "Términos", ...json(z.array(Termino)) },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { padreId } = c.req.valid("query");
      await tesauroExiste(id);
      const { rows } = await pool.query<z.infer<typeof Termino>>(
        `select t.id, t.etiqueta, t.padre_id as "padreId", t.nota_alcance as "notaAlcance",
                t.codigo_origen as "codigoOrigen", t.activo,
                array(select s.etiqueta from sinonimo s where s.termino_id = t.id order by s.etiqueta) as sinonimos,
                (select count(*)::int from termino h where h.padre_id = t.id) as especificos,
                (select count(distinct a.pieza_id)::int from asignacion_termino a where a.termino_id = t.id) as "enUso"
           from termino t
          where t.tesauro_id = $1 and t.padre_id is not distinct from $2::bigint
          order by t.etiqueta`,
        [id, padreId ?? null],
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/tesauros/{id}/buscar",
      tags: ["vocabularios"],
      summary: "Autocompletado: busca por el término o sus sinónimos y devuelve el preferido (RF-19)",
      middleware: [leer] as const,
      request: { params: IdEnRuta, query: BusquedaTermino },
      responses: {
        200: { description: "Términos", ...json(z.array(TerminoEncontrado)) },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { q, soloActivos } = c.req.valid("query");
      await tesauroExiste(id);
      // strpos y no like: lo que escribe el usuario no se interpreta como comodín. Primero los que empiezan como la
      // búsqueda; luego los que la contienen; al final los encontrados por un sinónimo.
      const { rows } = await pool.query<z.infer<typeof TerminoEncontrado>>(
        `with recursive
           q as (select lower(public.matp_unaccent($2)) as texto),
           coincidencias as (
             select distinct on (t.id) t.id, t.etiqueta, t.activo, t.padre_id,
                    case when strpos(lower(public.matp_unaccent(t.etiqueta)), q.texto) > 0 then null else s.etiqueta end as sinonimo,
                    case when strpos(lower(public.matp_unaccent(t.etiqueta)), q.texto) = 1 then 0
                         when strpos(lower(public.matp_unaccent(t.etiqueta)), q.texto) > 0 then 1 else 2 end as rango
               from termino t cross join q
               left join sinonimo s on s.termino_id = t.id and strpos(lower(public.matp_unaccent(s.etiqueta)), q.texto) > 0
              where t.tesauro_id = $1 and (not $3 or t.activo)
                and (strpos(lower(public.matp_unaccent(t.etiqueta)), q.texto) > 0 or s.id is not null)
              order by t.id, s.etiqueta
           ),
           primeros as (select * from coincidencias order by rango, etiqueta limit 20),
           ancestros(origen, padre_id, etiqueta, nivel) as (
             select p.id, p.padre_id, p.etiqueta, 0 from primeros p
             union all
             select a.origen, t.padre_id, t.etiqueta, a.nivel + 1
               from ancestros a join termino t on t.id = a.padre_id where a.nivel < 50
           )
         select p.id, p.etiqueta, p.sinonimo, p.activo,
                array(select a.etiqueta from ancestros a where a.origen = p.id order by a.nivel desc) as ruta
           from primeros p order by p.rango, p.etiqueta`,
        [id, q, soloActivos === "si"],
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/tesauros/{id}/terminos",
      tags: ["vocabularios"],
      summary: "Agrega un término, con su genérico y sus sinónimos (RF-16)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(TerminoDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      const terminoId = await transaccion((tx) => crearTermino(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ id: terminoId }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/terminos/{id}",
      tags: ["vocabularios"],
      summary: "Edita un término: etiqueta, genérico, sinónimos, nota y código de origen (RF-16)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(TerminoDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarTermino(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/terminos/{id}/estado",
      tags: ["vocabularios"],
      summary: "Activa o desactiva un término; uno en uso sigue visible en sus fichas (RF-20)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarTermino(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "delete",
      path: "/terminos/{id}",
      tags: ["vocabularios"],
      summary: "Elimina un término que nadie usa y que no tiene específicos (RF-20)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta },
      responses: { ...ok, ...respuestasDeError(401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => eliminarTermino(tx, id, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- diccionarios (RF-18)
  .openapi(
    createRoute({
      method: "get",
      path: "/diccionarios",
      tags: ["vocabularios"],
      summary: "Diccionarios cerrados con sus valores, en orden (RF-18)",
      middleware: [leer] as const,
      responses: {
        200: { description: "Diccionarios", ...json(z.array(Diccionario)) },
        ...respuestasDeError(401, 403),
      },
    }),
    async (c) => {
      const { rows } = await pool.query<z.infer<typeof Diccionario>>(
        `select d.id, d.clave, d.nombre,
                coalesce((select json_agg(json_build_object('id', v.id, 'etiqueta', v.etiqueta, 'orden', v.orden,
                                                            'activo', v.activo) order by v.orden, v.etiqueta)
                            from valor_diccionario v where v.diccionario_id = d.id), '[]') as valores
           from diccionario d order by d.nombre`,
      );
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/diccionarios",
      tags: ["vocabularios"],
      summary: "Crea un diccionario (RF-18)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { body: { required: true, ...json(DiccionarioNuevo) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 409) },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) => crearDiccionario(tx, datos, c.var.principal.usuarioId));
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/diccionarios/{id}/valores",
      tags: ["vocabularios"],
      summary: "Agrega un valor a un diccionario (RF-18)",
      middleware: [requierePermiso("configuracion", "crear")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(ValorDiccionarioDatos) } },
      responses: { ...creado, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      const valorId = await transaccion((tx) => agregarValor(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ id: valorId }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/valores/{id}",
      tags: ["vocabularios"],
      summary: "Renombra o reordena un valor de diccionario (RF-18)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(ValorDiccionarioDatos) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarValor(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/valores/{id}/estado",
      tags: ["vocabularios"],
      summary: "Activa o desactiva un valor de diccionario (RF-18)",
      middleware: [requierePermiso("configuracion", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Activacion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { activo } = c.req.valid("json");
      await transaccion((tx) => activarValor(tx, id, activo, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  // ---------------------------------------------------------------- normalización (RF-21)
  .openapi(
    createRoute({
      method: "get",
      path: "/normalizacion",
      tags: ["vocabularios"],
      summary: "Valores históricos de un campo con tesauro que todavía no tienen término (RF-21)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { query: FiltroNormalizacion },
      responses: {
        200: { description: "Valores", ...json(ListadoValoresHistoricos) },
        ...respuestasDeError(400, 401, 403, 404, 422),
      },
    }),
    async (c) => {
      const f = c.req.valid("query");
      const campo = await campoConTesauro(pool, f.campoId);
      // Sugerencia: un término activo cuyo nombre o sinónimo es igual al valor, sin tildes ni mayúsculas. Se calcula
      // solo para la página: en la consulta exterior, después del limit, y no para todos los valores pendientes.
      const { rows } = await pool.query<z.infer<typeof ListadoValoresHistoricos>["items"][number] & { total: number }>(
        `with pagina as (
           select valor_original as valor, count(distinct pieza_id)::int as piezas, count(*) over ()::int as total
             from asignacion_termino where campo_id = $1 and termino_id is null
            group by valor_original
            order by piezas desc, valor_original
            limit $3 offset $4
         )
         select p.valor, p.piezas, p.total,
                (select json_build_object('id', t.id, 'etiqueta', t.etiqueta)
                   from termino t
                  where t.tesauro_id = $2 and t.activo
                    and (lower(public.matp_unaccent(t.etiqueta)) = lower(public.matp_unaccent(btrim(p.valor)))
                         or exists (select 1 from sinonimo s where s.termino_id = t.id
                                       and lower(public.matp_unaccent(s.etiqueta)) = lower(public.matp_unaccent(btrim(p.valor)))))
                  limit 1) as sugerido
           from pagina p
          order by p.piezas desc, p.valor`,
        [f.campoId, campo.tesauroId, f.tamano, (f.pagina - 1) * f.tamano],
      );
      return c.json({ total: rows[0]?.total ?? 0, items: rows.map(({ total: _, ...r }) => r) }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/normalizacion",
      tags: ["vocabularios"],
      summary: "Asigna un término a uno o varios valores históricos; el texto original se conserva (RF-21)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { body: { required: true, ...json(Normalizacion) } },
      responses: {
        200: { description: "Normalizado", ...json(z.object({ piezas: z.number() })) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const resultado = await transaccion((tx) => normalizar(tx, datos, c.var.principal.usuarioId));
      return c.json(resultado, 200);
    },
  );
