// Componente `consulta`: la búsqueda paginada con los permisos y la visibilidad del usuario (RF-41 a RF-43, RNF-04).
// La usan la ruta y la medición de rendimiento; `reportes` reutiliza las condiciones para exportar búsquedas (RF-48).
import type { FiltrosPiezas, ListadoPiezas } from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";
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
  ["estadoId", "estado"],
  ["coleccionId", "coleccion"],
  ["ubicacionId", "ubicacion"],
  ["regimenId", "regimen_tenencia"],
];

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
  if (f.incompletas)
    condiciones.push(
      `${f.incompletas === "si" ? "" : "not "}exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id)`,
    );
  if (f.estadoId) agregar("p.estado_id = $?", f.estadoId);
  if (f.revision) agregar("p.revision = $?", f.revision);
  if (f.coleccionId) agregar(`p.coleccion_id in ${conDescendientes("coleccion")}`, f.coleccionId);
  if (f.ubicacionId) agregar(`p.ubicacion_id in ${conDescendientes("ubicacion")}`, f.ubicacionId);
  if (f.regimenId) agregar("p.regimen_id = $?", f.regimenId);
  await filtrarPorCampos([f.campo ?? []].flat(), ocultos, agregar);
  return { condiciones, params };
}

export async function buscarPiezas(f: Filtros, principal: Principal): Promise<Listado> {
  const { ocultos } = principal;
  const { condiciones, params } = await condicionesDeBusqueda(f, principal);
  params.push(f.tamano, (f.pagina - 1) * f.tamano);

  // Primero la página y después sus columnas: si no, las subconsultas corren también para las filas que salta el
  // offset, y la última página de 20 000 piezas pasa del segundo.
  const { rows } = await pool.query<Listado["items"][number] & { total: number }>(
    `with pagina as (
       select p.id, count(*) over () as total
         from pieza p
        where ${condiciones.join(" and ")}
        order by p.id desc
        limit $${params.length - 1} offset $${params.length})
     select p.id, p.denominacion, p.baja_en as "bajaEn", p.revision,
            (select etiqueta from valor_diccionario v where v.id = p.estado_id) as estado,
            exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id) as incompleta,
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
            params.slice(0, -2),
          )
        ).rows[0]!.n
      : 0);
  const items = rows.map(({ total: _, ...r }) => ({
    ...r,
    estado: ocultos.has("estado") ? null : r.estado,
    identificadores: ocultos.has("identificadores") ? [] : r.identificadores,
  }));
  return { pagina: f.pagina, tamano: f.tamano, total, items };
}
