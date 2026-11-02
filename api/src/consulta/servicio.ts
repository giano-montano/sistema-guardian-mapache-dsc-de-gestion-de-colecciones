// Componente `consulta`: la búsqueda paginada con los permisos y la visibilidad del usuario (RF-41 a RF-43, RNF-04).
// La usan la ruta y la medición de rendimiento; `reportes` la reutilizará para exportar búsquedas (RF-48).
import type { FiltrosPiezas, ListadoPiezas } from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";
import { normalizarCodigo } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";
import type { Principal } from "../http/tipos";
import { type Agregar, conDescendientes, filtrarPorCampos } from "./filtros";
import { camposOcultos } from "./visibilidad";

// Las fechas salen de pg como Date y viajan como texto ISO en el JSON: por eso los tipos dicen string.
type Listado = z.infer<typeof ListadoPiezas>;

export async function buscarPiezas(f: z.infer<typeof FiltrosPiezas>, principal: Principal): Promise<Listado> {
  if (f.estado === "bajas" && !principal.permisos.has("piezas:aprobar"))
    throw new ErrorDeNegocio(403, "No tienes permiso para ver las piezas dadas de baja");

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
  if (f.texto) agregar("p.busqueda @@ websearch_to_tsquery('spanish', public.matp_unaccent($?))", f.texto);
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
  await filtrarPorCampos([f.campo ?? []].flat(), camposOcultos(principal), agregar);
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
  return { pagina: f.pagina, tamano: f.tamano, total: rows[0]?.total ?? 0, items: rows.map(({ total: _, ...r }) => r) };
}
