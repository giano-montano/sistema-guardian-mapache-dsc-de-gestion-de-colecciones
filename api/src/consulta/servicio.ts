// Componente `consulta`: la búsqueda paginada con los permisos y la visibilidad del usuario (RF-41 a RF-43, RNF-04).
// La usan la ruta y la medición de rendimiento; `reportes` reutiliza las condiciones para exportar búsquedas (RF-48).
import type { FiltrosPiezas, ListadoPiezas, ResumenCatalogo } from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";
import { firmador, mediosConfigurados } from "../compartido/medios";
import { normalizarCodigo } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";
import type { Principal } from "../http/tipos";
import { type Agregar, conDescendientes, filtrarPorCampos } from "./filtros";

// Las fechas salen de pg como Date y viajan como texto ISO en el JSON: por eso los tipos dicen string.
type Listado = z.infer<typeof ListadoPiezas>;
type Filtros = z.infer<typeof FiltrosPiezas>;
export type FiltrosBusqueda = Omit<Filtros, "pagina" | "tamano">;

/** El campo del sistema que mira cada filtro propio, para la visibilidad por rol (RF-57). */
const FILTRO_DEL_CAMPO: [keyof FiltrosBusqueda, string][] = [
  ["codigo", "identificadores"],
  ["sinTipoId", "identificadores"],
  ["pendienteTipoId", "identificadores"],
  ["sinFotos", "fotos"],
  ["estadoId", "estado"],
  ["sinEstado", "estado"],
  ["sinUbicacion", "ubicacion"],
  ["coleccionId", "coleccion"],
  ["ubicacionId", "ubicacion"],
  ["regimenId", "regimen_tenencia"],
];

/** La pieza no tiene ese tipo de identificador y su régimen lo admite (o aún no tiene régimen): RF-04, RF-06. */
const PENDIENTE_DE_CODIGO = `not exists (select 1 from identificador i where i.pieza_id = p.id and i.tipo_id = $?)
  and (p.regimen_id is null or exists (select 1 from tipo_identificador_regimen r where r.regimen_id = p.regimen_id and r.tipo_id = $?))`;
/** Le falta un campo obligatorio que el rol ve: lo oculto no cuenta, como en la ficha (RF-27, RF-57). */
const FALTA_ALGO = `exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id and pf.clave <> all($?::text[]))`;
const CON_FOTOS = `exists (select 1 from adjunto a where a.pieza_id = p.id and a.clase = 'foto' and a.retirado_en is null)`;
const SIN_FOTOS = `not ${CON_FOTOS}`;

/**
 * Las condiciones del WHERE (sobre `pieza p`) y sus parámetros, con los permisos y la visibilidad del usuario. Las
 * comparten la búsqueda paginada y la exportación de la búsqueda (`reportes`, RF-48): exportan lo mismo que se ve.
 */
export async function condicionesDeBusqueda(f: FiltrosBusqueda, principal: Principal) {
  if (f.estado === "bajas" && !principal.permisos.has("piezas:aprobar"))
    throw new ErrorDeNegocio(403, "No tienes permiso para ver las piezas dadas de baja");

  // RF-57: un filtro sobre un campo del sistema oculto para el rol se rechaza, como si el campo no existiera.
  const { ocultos } = principal;
  const vetado = FILTRO_DEL_CAMPO.find(([filtro, clave]) => f[filtro] !== undefined && ocultos.has(clave));
  if (vetado) throw new ErrorDeNegocio(400, `No existe el filtro «${vetado[0]}»`);

  const condiciones = [f.estado === "bajas" ? "p.baja_en is not null" : "p.baja_en is null"];
  const params: unknown[] = [];
  const agregar: Agregar = (sql, ...valores) => {
    let i = 0;
    condiciones.push(sql.replace(/\$\?/g, () => `$${params.push(valores[i++])}`));
  };
  if (f.q) {
    // Un código exacto, una palabra del índice de texto o parte de la denominación («tor» encuentra «Toro»).
    const codigo = ocultos.has("identificadores") ? "" : normalizarCodigo(f.q);
    agregar(
      `(${codigo ? "exists (select 1 from identificador i where i.pieza_id = p.id and i.valor_normalizado = $?) or " : ""}
        ${ocultos.has("descripcion") ? "false" : "p.busqueda @@ websearch_to_tsquery('spanish', public.matp_unaccent($?))"}
        or strpos(lower(public.matp_unaccent(p.denominacion)), lower(public.matp_unaccent($?))) > 0)`,
      ...(codigo ? [codigo] : []),
      ...(ocultos.has("descripcion") ? [] : [f.q]),
      f.q,
    );
  }
  // RNF-04 (3 s, D-27): usa identificador_valor_idx.
  if (f.codigo)
    agregar(
      "exists (select 1 from identificador i where i.pieza_id = p.id and i.valor_normalizado = $?)",
      normalizarCodigo(f.codigo),
    );
  // `busqueda` junta la denominación y la descripción: si la descripción está oculta, se busca solo en la denominación.
  if (f.texto)
    agregar(
      `${ocultos.has("descripcion") ? "pg_catalog.to_tsvector('spanish'::regconfig, public.matp_unaccent(p.denominacion))" : "p.busqueda"}
        @@ websearch_to_tsquery('spanish', public.matp_unaccent($?))`,
      f.texto,
    );
  if (f.sinTipoId)
    agregar("not exists (select 1 from identificador i where i.pieza_id = p.id and i.tipo_id = $?)", f.sinTipoId);
  if (f.pendienteTipoId) agregar(PENDIENTE_DE_CODIGO, f.pendienteTipoId, f.pendienteTipoId);
  if (f.sinFotos) condiciones.push(f.sinFotos === "si" ? SIN_FOTOS : CON_FOTOS);
  if (f.sinEstado) condiciones.push("p.estado_id is null");
  if (f.sinUbicacion) condiciones.push("p.ubicacion_id is null");
  if (f.incompletas) agregar(`${f.incompletas === "si" ? "" : "not "}${FALTA_ALGO}`, [...ocultos]);
  if (f.estadoId) agregar("p.estado_id = $?", f.estadoId);
  if (f.revision) agregar("p.revision = $?", f.revision);
  if (f.coleccionId) agregar(`p.coleccion_id in ${conDescendientes("coleccion")}`, f.coleccionId);
  if (f.ubicacionId)
    agregar(
      f.ubicacionExacta ? "p.ubicacion_id = $?" : `p.ubicacion_id in ${conDescendientes("ubicacion")}`,
      f.ubicacionId,
    );
  if (f.regimenId) agregar("p.regimen_id = $?", f.regimenId);
  await filtrarPorCampos([f.campo ?? []].flat(), ocultos, agregar);
  return { condiciones, params };
}

export async function buscarPiezas(f: Filtros, principal: Principal): Promise<Listado> {
  const { ocultos } = principal;
  const { condiciones, params } = await condicionesDeBusqueda(f, principal);
  const paramsDelFiltro = [...params];
  params.push(f.tamano, (f.pagina - 1) * f.tamano, [...ocultos]);

  // Primero la página y después sus columnas: si no, las subconsultas corren también para las filas que salta el
  // offset, y la última página de 20 000 piezas pasa del segundo.
  const { rows } = await pool.query<Listado["items"][number] & { total: number; claveFoto: string | null }>(
    `with pagina as (
       select p.id, count(*) over () as total
         from pieza p
        where ${condiciones.join(" and ")}
        order by p.id desc
        limit $${params.length - 2} offset $${params.length - 1})
     select p.id, p.denominacion, p.baja_en as "bajaEn", p.revision,
            (select etiqueta from valor_diccionario v where v.id = p.estado_id) as estado,
            ${FALTA_ALGO.replace("$?", `$${params.length}`)} as incompleta,
            public.matp_ruta_coleccion(p.coleccion_id) as coleccion,
            public.matp_ruta_ubicacion(p.ubicacion_id) as ubicacion,
            (select coalesce(a.clave_miniatura, a.clave) from adjunto a
              where a.pieza_id = p.id and a.principal and a.retirado_en is null) as "claveFoto",
            coalesce((select json_agg(json_build_object('tipo', t.nombre, 'valor', i.valor_original) order by t.id, i.id)
                        from identificador i join tipo_identificador t on t.id = i.tipo_id
                       where i.pieza_id = p.id), '[]') as identificadores,
            pagina.total
       from pagina join pieza p on p.id = pagina.id
      order by p.id desc`,
    params,
  );
  // Una página pasada del final no trae filas de donde leer el total: se cuenta aparte.
  const total =
    rows[0]?.total ??
    (f.pagina > 1
      ? (
          await pool.query<{ n: number }>(
            `select count(*)::int as n from pieza p where ${condiciones.join(" and ")}`,
            paramsDelFiltro,
          )
        ).rows[0]!.n
      : 0);
  // Sin bucket configurado, el listado sigue funcionando: solo no muestra fotos.
  const firmar = rows.some((r) => r.claveFoto) && !ocultos.has("fotos") && mediosConfigurados() ? firmador() : null;
  const items = await Promise.all(
    rows.map(async ({ total: _, claveFoto, ...r }) => ({
      ...r,
      estado: ocultos.has("estado") ? null : r.estado,
      identificadores: ocultos.has("identificadores") ? [] : r.identificadores,
      coleccion: ocultos.has("coleccion") ? null : r.coleccion,
      ubicacion: ocultos.has("ubicacion") ? null : r.ubicacion,
      miniatura: firmar && claveFoto ? await firmar.lectura(claveFoto) : null,
    })),
  );
  return { pagina: f.pagina, tamano: f.tamano, total, items };
}

/** El estado del catálogo para Inicio: lo que hay y lo que espera trabajo, sin lo que el rol no ve (RF-57). */
export async function resumirCatalogo({ ocultos }: Principal): Promise<z.infer<typeof ResumenCatalogo>> {
  const { rows: tipos } = await pool.query<{ id: number; nombre: string }>(
    `select id::int, nombre from tipo_identificador where activo and unico and inmutable order by orden, id limit 1`,
  );
  const tipo = ocultos.has("identificadores") ? undefined : tipos[0];
  const [conteos, estados] = await Promise.all([
    pool.query<{ activas: number; incompletas: number; en_curacion: number; sin_fotos: number; pendientes: number }>(
      `select count(*)::int as activas,
              count(*) filter (where ${FALTA_ALGO.replace("$?", "$1")})::int as incompletas,
              count(*) filter (where p.revision in ('pendiente', 'en_revision'))::int as en_curacion,
              count(*) filter (where ${SIN_FOTOS})::int as sin_fotos,
              count(*) filter (where ${tipo ? PENDIENTE_DE_CODIGO.replaceAll("$?", "$2::bigint") : "false"})::int as pendientes
         from pieza p where p.baja_en is null`,
      tipo ? [[...ocultos], tipo.id] : [[...ocultos]],
    ),
    ocultos.has("estado")
      ? { rows: [] }
      : pool.query<{ estado: string | null; piezas: number }>(
          `select v.etiqueta as estado, count(*)::int as piezas
             from pieza p left join valor_diccionario v on v.id = p.estado_id
            where p.baja_en is null group by v.etiqueta, v.orden order by v.orden nulls last`,
        ),
  ]);
  const c = conteos.rows[0]!;
  return {
    activas: c.activas,
    incompletas: c.incompletas,
    completitud: c.activas ? Math.round(((c.activas - c.incompletas) / c.activas) * 100) : 100,
    enCuracion: c.en_curacion,
    tipoPrincipal: tipo ?? null,
    pendientesDeCodigo: tipo ? c.pendientes : null,
    sinFotos: ocultos.has("fotos") ? null : c.sin_fotos,
    porEstado: estados.rows,
  };
}
