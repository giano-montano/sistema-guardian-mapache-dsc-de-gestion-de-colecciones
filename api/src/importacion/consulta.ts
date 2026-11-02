// Componente `importacion`: la bitácora de cargas (RF-39), las filas del lote por categoría (RF-34), la previsualización
// campo por campo (RF-35) y el reporte de errores (RF-38). Solo lee, salvo el reporte, que se guarda en el bucket.
import type { CambioCampo, FiltrosFilas, ListadoFilas, ListadoLotes, Lote } from "@matp/esquemas";
import * as XLSX from "xlsx";
import type { z } from "zod";
import { pool } from "../compartido/db";
import { firmador } from "../compartido/medios";
import { ErrorDeNegocio } from "../http/errores";
import { encabezadoComparable } from "./mapeo";

type LoteFila = z.infer<typeof Lote>;

const COLUMNAS_LOTE = `l.id, l.nombre_archivo as "nombreArchivo", l.plantilla_id::int as "plantillaId", pl.nombre as plantilla,
  l.estado, l.total, l.conteos, uc.name as "creadoPor", l.creado_en as "creadoEn", l.procesado_en as "procesadoEn",
  ua.name as "aprobadoPor", l.aprobado_en as "aprobadoEn", l.terminado_en as "terminadoEn",
  (select count(*)::int from fila_importacion f
    where f.lote_id = l.id and f.clase in ('duplicado', 'conflicto') and f.decision is null) as pendientes,
  (select count(*)::int from fila_importacion f where f.lote_id = l.id and f.aplicada) as aplicadas`;
const DESDE_LOTE = `from lote_importacion l
  join "user" uc on uc.id = l.creado_por
  left join "user" ua on ua.id = l.aprobado_por
  left join plantilla_mapeo pl on pl.id = l.plantilla_id`;

export async function listarLotes(pagina: number, tamano: number): Promise<z.infer<typeof ListadoLotes>> {
  const [{ rows }, conteo] = await Promise.all([
    pool.query<z.infer<typeof ListadoLotes>["items"][number]>(
      `select ${COLUMNAS_LOTE} ${DESDE_LOTE} order by l.creado_en desc limit $1 offset $2`,
      [tamano, (pagina - 1) * tamano],
    ),
    pool.query<{ n: number }>(`select count(*)::int as n from lote_importacion`),
  ]);
  return { pagina, tamano, total: conteo.rows[0]!.n, items: rows };
}

export async function obtenerLote(loteId: string): Promise<LoteFila> {
  const { rows } = await pool.query<Omit<LoteFila, "plantillaSugerida">>(
    `select ${COLUMNAS_LOTE}, l.encabezados, l.columnas ${DESDE_LOTE} where l.id = $1`,
    [loteId],
  );
  const lote = rows[0];
  if (!lote) throw new ErrorDeNegocio(404, "El lote no existe");
  return { ...lote, plantillaSugerida: await sugerirPlantilla(lote.encabezados) };
}

/** La plantilla activa que más encabezados del archivo reconoce, si reconoce al menos dos (RF-29). */
async function sugerirPlantilla(encabezados: string[]) {
  const { rows } = await pool.query<{ id: number; columnas: { encabezado: string }[] }>(
    `select id::int, columnas from plantilla_mapeo where activo order by id`,
  );
  const delArchivo = new Set(encabezados.map(encabezadoComparable));
  let mejor: { id: number; reconocidas: number } | null = null;
  for (const p of rows) {
    const reconocidas = p.columnas.filter((c) => delArchivo.has(encabezadoComparable(c.encabezado))).length;
    if (reconocidas >= 2 && (!mejor || reconocidas > mejor.reconocidas)) mejor = { id: p.id, reconocidas };
  }
  return mejor?.id ?? null;
}

const COLUMNAS_FILA = `f.numero, f.datos ->> 'denominacion' as denominacion,
  coalesce(array(select x ->> 'valor' from jsonb_array_elements(f.datos -> 'identificadores') x), '{}') as identificadores,
  f.clase, f.observaciones, f.pieza_id::int as "piezaId",
  coalesce((select jsonb_agg(c || jsonb_build_object('denominacion', p.denominacion))
              from jsonb_array_elements(f.candidatos) c left join pieza p on p.id = (c ->> 'piezaId')::bigint), '[]') as candidatos,
  f.decision, f.decision_pieza_id::int as "decisionPiezaId", f.aplicada, f.resultado,
  f.resultado_pieza_id::int as "resultadoPiezaId"`;

type Fila = z.infer<typeof ListadoFilas>["items"][number];

/**
 * Las filas del lote. Sin lo que el rol no ve (RF-57): los códigos, si oculta los identificadores, y las observaciones
 * de las columnas que van a un campo oculto (citan el valor de la celda).
 */
export async function listarFilas(
  loteId: string,
  f: z.infer<typeof FiltrosFilas>,
  ocultos: ReadonlySet<string>,
): Promise<z.infer<typeof ListadoFilas>> {
  const condiciones = ["f.lote_id = $1"];
  const params: unknown[] = [loteId];
  if (f.clase) condiciones.push(`f.clase = $${params.push(f.clase)}`);
  if (f.conObservaciones) condiciones.push("jsonb_array_length(f.observaciones) > 0");
  const donde = condiciones.join(" and ");
  const [{ rows }, conteo] = await Promise.all([
    pool.query<Fila>(
      `select ${COLUMNAS_FILA} from fila_importacion f where ${donde} order by f.numero
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, f.tamano, (f.pagina - 1) * f.tamano],
    ),
    pool.query<{ n: number }>(`select count(*)::int as n from fila_importacion f where ${donde}`, params),
  ]);
  if (!ocultos.size) return { pagina: f.pagina, tamano: f.tamano, total: conteo.rows[0]!.n, items: rows };
  const ocultas = await columnasOcultas(loteId, ocultos);
  const items = rows.map((r) => ({
    ...r,
    identificadores: ocultos.has("identificadores") ? [] : r.identificadores,
    observaciones: r.observaciones.filter((o) => !ocultas.has(o.campo)),
  }));
  return { pagina: f.pagina, tamano: f.tamano, total: conteo.rows[0]!.n, items };
}

/** Los encabezados del lote que van a algo oculto para el rol y las etiquetas de los campos ocultos. */
async function columnasOcultas(loteId: string, ocultos: ReadonlySet<string>) {
  const { rows } = await pool.query<{
    columnas: { encabezado: string; destino: { campo?: string; identificador?: number } | null }[] | null;
    etiquetas: string[];
  }>(
    `select columnas, array(select etiqueta from campo_ficha where clave = any($2::text[])) as etiquetas
       from lote_importacion where id = $1`,
    [loteId, [...ocultos]],
  );
  const ocultas = new Set(rows[0]?.etiquetas ?? []);
  for (const c of rows[0]?.columnas ?? [])
    if (
      (c.destino?.campo && ocultos.has(c.destino.campo)) ||
      (c.destino?.identificador && ocultos.has("identificadores"))
    )
      ocultas.add(c.encabezado);
  return ocultas;
}

/**
 * Una fila con sus datos de origen y, si va a tocar una pieza existente, la comparación campo por campo entre lo que
 * tiene la pieza y lo que trae la fila (RF-35). Sin lo que el rol no ve (RF-57).
 */
export async function detalleFila(loteId: string, numero: number, ocultos: ReadonlySet<string>) {
  const { rows } = await pool.query<
    Fila & { datos: Record<string, unknown> | null; origen: [string, string][] | null }
  >(`select ${COLUMNAS_FILA}, f.datos, f.origen from fila_importacion f where f.lote_id = $1 and f.numero = $2`, [
    loteId,
    numero,
  ]);
  const fila = rows[0];
  if (!fila) throw new ErrorDeNegocio(404, "La fila no existe en el lote");
  const { datos, origen, ...resto } = fila;
  const destino = fila.decisionPiezaId ?? fila.piezaId ?? fila.candidatos.find((c) => c.piezaId)?.piezaId ?? null;
  const cambios = datos ? await comparar(datos, destino, ocultos) : [];
  return { ...resto, origen: ocultos.has("datos_origen") ? [] : (origen ?? []), cambios };
}

/** Los valores como texto legible, de los dos lados: etiquetas de diccionario y de término, rutas, códigos. */
async function comparar(datos: Record<string, unknown>, piezaId: number | null, ocultos: ReadonlySet<string>) {
  const { rows } = await pool.query<{ campo: string; clave: string; actual: string | null; entrante: string | null }>(
    `with d as (select $1::jsonb as d),
          p as (select * from pieza where id = $2),
          c as (select id, clave, etiqueta, tipo, orden from campo_ficha where tipo <> 'sistema' and activo)
     select 'Denominación' as campo, 'denominacion' as clave, (select denominacion from p) as actual,
            d.d ->> 'denominacion' as entrante, 0 as orden from d
     union all
     select 'Identificadores', 'identificadores',
            (select string_agg(t.nombre || ': ' || i.valor_original, ' · ' order by t.orden, i.id)
               from identificador i join tipo_identificador t on t.id = i.tipo_id where i.pieza_id = $2),
            (select string_agg(t.nombre || ': ' || (x ->> 'valor'), ' · ')
               from jsonb_array_elements(d.d -> 'identificadores') x join tipo_identificador t on t.id = (x ->> 'tipoId')::bigint),
            1 from d
     union all
     select 'Colección', 'coleccion', public.matp_ruta_coleccion((select coleccion_id from p)),
            public.matp_ruta_coleccion((d.d ->> 'coleccionId')::bigint), 2 from d
     union all
     select 'Ubicación', 'ubicacion', public.matp_ruta_ubicacion((select ubicacion_id from p)),
            public.matp_ruta_ubicacion((d.d ->> 'ubicacionId')::bigint), 3 from d
     union all
     select c.etiqueta, c.clave,
            case c.tipo
              when 'diccionario' then (select etiqueta from valor_diccionario where id = ((select valores from p) ->> c.clave)::bigint)
              when 'termino' then (select string_agg(coalesce(t.etiqueta, a.valor_original), ', ' order by a.id)
                                     from asignacion_termino a left join termino t on t.id = a.termino_id
                                    where a.pieza_id = $2 and a.campo_id = c.id)
              else (select valores from p) ->> c.clave end,
            case c.tipo
              when 'diccionario' then (select etiqueta from valor_diccionario where id = (d.d -> 'valores' ->> c.clave)::bigint)
              when 'termino' then nullif(concat_ws(', ',
                  (select string_agg(t.etiqueta, ', ') from jsonb_array_elements_text(d.d -> 'valores' -> c.clave) x
                     join termino t on t.id = x::bigint),
                  (select string_agg(h ->> 'valor', ', ') from jsonb_array_elements(d.d -> 'historicos') h
                    where (h ->> 'campoId')::bigint = c.id)), '')
              else d.d -> 'valores' ->> c.clave end,
            10 + c.orden
       from c, d
     order by 5`,
    [JSON.stringify(datos), piezaId],
  );
  return rows
    .filter((r) => !ocultos.has(r.clave) && (r.actual !== null || r.entrante !== null))
    .map(({ campo, actual, entrante }) => ({ campo, actual, entrante })) satisfies z.infer<typeof CambioCampo>[];
}

/**
 * El reporte de errores (RF-38): cada fila rechazada o con observaciones, con su campo y motivo, en Excel. Se guarda
 * en el bucket (imports/, que se limpia solo) y se entrega por URL: ningún archivo pasa por la API (guía §1).
 */
export async function reporteErrores(loteId: string) {
  const { rows: lote } = await pool.query<{ nombre_archivo: string }>(
    `select nombre_archivo from lote_importacion where id = $1`,
    [loteId],
  );
  if (!lote[0]) throw new ErrorDeNegocio(404, "El lote no existe");
  const { rows } = await pool.query<{
    numero: number;
    clase: string | null;
    resultado: string | null;
    denominacion: string | null;
    campo: string;
    mensaje: string;
  }>(
    `select f.numero, f.clase, f.resultado, f.datos ->> 'denominacion' as denominacion, o ->> 'campo' as campo,
            o ->> 'mensaje' as mensaje
       from fila_importacion f cross join lateral jsonb_array_elements(f.observaciones) o
      where f.lote_id = $1 order by f.numero`,
    [loteId],
  );
  const hoja = XLSX.utils.aoa_to_sheet([
    ["Fila", "Clasificación", "Resultado", "Denominación", "Campo", "Motivo"],
    ...rows.map((r) => [r.numero, r.clase ?? "", r.resultado ?? "", r.denominacion ?? "", r.campo, r.mensaje]),
  ]);
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, "Errores");
  const bytes = new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
  const medios = firmador();
  const clave = `imports/reportes/${loteId}-${Date.now()}.xlsx`;
  await medios.guardar(clave, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes);
  const nombre = `errores ${lote[0].nombre_archivo.replace(/\.[^.]+$/, "")}.xlsx`;
  return { url: await medios.lectura(clave, nombre), filas: new Set(rows.map((r) => r.numero)).size };
}
