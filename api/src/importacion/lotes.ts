// Componente `importacion`: crear el lote (RF-28), procesarlo con un mapeo (RF-29 a RF-31, RF-37) y clasificar sus filas
// (RF-32 a RF-34). El catálogo no cambia hasta aplicar el lote (`aplicar.ts`).
//
// El archivo se lee una sola vez, al crear el lote, en un worker_thread (`leerHoja`); sus celdas quedan en
// fila_importacion. Procesar y volver a procesar con otro mapeo trabaja sobre esa copia, sin volver al bucket.
import type { Procesamiento } from "@matp/esquemas";
import type { z } from "zod";
import { registrarAuditoria } from "../auditoria/registrar";
import { pool, type Tx } from "../compartido/db";
import { paraComparar } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";
import { leerCampos } from "../piezas/campos";
import { type Catalogo, encabezadoComparable, mapearFila, ubicarColumnas } from "./mapeo";

/** Más filas que esto se dividen en varios archivos: procesar tiene que caber en un request (guía §1). */
export const MAX_FILAS = 30_000;
const BLOQUE_SQL = 1000;

// ---------------------------------------------------------------- crear el lote (RF-28)

export async function crearLote(tx: Tx, filas: string[][], clave: string, nombreArchivo: string, autorId: string) {
  const [encabezados, ...datos] = filas;
  if (!encabezados?.some((e) => e.trim()) || !datos.length)
    throw new ErrorDeNegocio(
      422,
      "La hoja no tiene filas: la primera fila son los encabezados y debajo van las piezas",
    );
  if (datos.length > MAX_FILAS)
    throw new ErrorDeNegocio(
      422,
      `La hoja tiene ${datos.length.toLocaleString("es-PE")} filas: divídela en archivos de hasta ${MAX_FILAS.toLocaleString("es-PE")}`,
    );
  const { rows } = await tx.query<{ id: string }>(
    `insert into lote_importacion (nombre_archivo, clave, encabezados, total, creado_por)
     values ($1, $2, $3, $4, $5) returning id`,
    [nombreArchivo, clave, encabezados.map((e) => e.trim()), datos.length, autorId],
  );
  const id = rows[0]!.id;
  // En bloques: un solo insert de 20 000 filas con 46 columnas pasaría del tamaño razonable de un parámetro.
  for (let i = 0; i < datos.length; i += BLOQUE_SQL) {
    const bloque = datos.slice(i, i + BLOQUE_SQL).map((celdas, j) => ({ n: i + j + 2, c: celdas }));
    await tx.query(
      `insert into fila_importacion (lote_id, numero, celdas)
       select $1, x.n, array(select c from jsonb_array_elements_text(x.c) with ordinality as e (c, i) order by i)
         from jsonb_to_recordset($2::jsonb) as x (n int, c jsonb)`,
      [id, JSON.stringify(bloque)],
    );
  }
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "lote_importacion",
    registroId: id,
    operacion: "crear",
    loteId: id,
    nuevo: { nombreArchivo, filas: datos.length, columnas: encabezados.length },
  });
  return id;
}

// ---------------------------------------------------------------- el catálogo para mapear

/** Nombre → id, sin los nombres repetidos (dos «Vitrina A» en salas distintas): esos solo se ubican por su ruta. */
function porNombreUnico(filas: { id: number; nombre: string; ruta: string }[]) {
  const veces = new Map<string, number>();
  for (const f of filas) veces.set(paraComparar(f.nombre), (veces.get(paraComparar(f.nombre)) ?? 0) + 1);
  const mapa = new Map<string, number>();
  for (const f of filas) {
    mapa.set(paraComparar(f.ruta), f.id);
    if (veces.get(paraComparar(f.nombre)) === 1) mapa.set(paraComparar(f.nombre), f.id);
  }
  return mapa;
}

/** Una consulta tras otra: dentro de una transacción todas van por la misma conexión. */
export async function leerCatalogo(bd: Pick<Tx, "query"> = pool): Promise<Catalogo> {
  const campos = await leerCampos(bd);
  const tesauroIds = [...campos.values()].flatMap((c) => (c.tesauroId ? [c.tesauroId] : []));
  const tipos = await bd.query<{
    id: number;
    nombre: string;
    formato: string | null;
    formatoEtiqueta: string | null;
    activo: boolean;
  }>(`select id::int, nombre, formato, formato_etiqueta as "formatoEtiqueta", activo from tipo_identificador`);
  const valores = await bd.query<{ diccionario: number; id: number; etiqueta: string }>(
    `select diccionario_id::int as diccionario, id::int, etiqueta from valor_diccionario where activo`,
  );
  // El preferido y sus sinónimos llevan al término preferido (RF-19). Los inactivos no se asignan (RF-20).
  const terminos = await bd.query<{ tesauro: number; id: number; etiqueta: string }>(
    `select t.tesauro_id::int as tesauro, t.id::int, t.etiqueta from termino t
        where t.activo and t.tesauro_id = any($1::bigint[])
       union all
       select s.tesauro_id::int, s.termino_id::int, s.etiqueta from sinonimo s join termino t on t.id = s.termino_id
        where t.activo and s.tesauro_id = any($1::bigint[])`,
    [tesauroIds],
  );
  const colecciones = await bd.query<{ id: number; nombre: string; ruta: string }>(
    `select id::int, nombre, public.matp_ruta_coleccion(id) as ruta from coleccion where activo`,
  );
  const ubicaciones = await bd.query<{ id: number; nombre: string; ruta: string }>(
    `select id::int, nombre, public.matp_ruta_ubicacion(id) as ruta from ubicacion where activo`,
  );
  const regimenes = await bd.query<{ id: number; nombre: string }>(
    `select id::int, nombre from regimen_tenencia where activo`,
  );
  const agrupar = (filas: { grupo: number; id: number; etiqueta: string }[]) => {
    const mapa = new Map<number, Map<string, number>>();
    for (const f of filas) {
      const m = mapa.get(f.grupo) ?? new Map<string, number>();
      if (!m.has(paraComparar(f.etiqueta))) m.set(paraComparar(f.etiqueta), f.id);
      mapa.set(f.grupo, m);
    }
    return mapa;
  };
  return {
    campos,
    tipos: new Map(tipos.rows.map((t) => [t.id, t])),
    diccionarios: agrupar(valores.rows.map((v) => ({ grupo: v.diccionario, id: v.id, etiqueta: v.etiqueta }))),
    tesauros: agrupar(terminos.rows.map((t) => ({ grupo: t.tesauro, id: t.id, etiqueta: t.etiqueta }))),
    colecciones: porNombreUnico(colecciones.rows),
    ubicaciones: porNombreUnico(ubicaciones.rows),
    regimenes: new Map(regimenes.rows.map((r) => [paraComparar(r.nombre), r.id])),
  };
}

// ---------------------------------------------------------------- procesar (RF-29 a RF-31, RF-37)

/** Bloquea el lote y verifica que se pueda procesar: antes de aprobarlo, se puede volver a procesar con otro mapeo. */
async function bloquearLote(tx: Tx, loteId: string) {
  const { rows } = await tx.query<{ estado: string; encabezados: string[]; nombre_archivo: string }>(
    `select estado, encabezados, nombre_archivo from lote_importacion where id = $1 for update`,
    [loteId],
  );
  const lote = rows[0];
  if (!lote) throw new ErrorDeNegocio(404, "El lote no existe");
  return lote;
}

export async function procesarLote(tx: Tx, loteId: string, p: z.infer<typeof Procesamiento>, autorId: string) {
  const lote = await bloquearLote(tx, loteId);
  if (lote.estado !== "mapeo" && lote.estado !== "listo")
    throw new ErrorDeNegocio(409, "El lote ya se aprobó o se canceló: no se puede volver a procesar");
  if (p.plantillaId !== null) {
    const { rowCount } = await tx.query(`select 1 from plantilla_mapeo where id = $1`, [p.plantillaId]);
    if (!rowCount) throw new ErrorDeNegocio(422, "La plantilla no existe");
  }
  const encabezadosLote = new Set(lote.encabezados.map(encabezadoComparable));
  const columnas = p.columnas.filter((c) => encabezadosLote.has(encabezadoComparable(c.encabezado)));
  if (!columnas.some((c) => c.destino && "campo" in c.destino && c.destino.campo === "denominacion"))
    throw new ErrorDeNegocio(422, "Elige la columna de la denominación: sin ella no se puede crear ninguna pieza", [
      { campo: "columnas", mensaje: "Falta la columna de la denominación" },
    ]);

  const catalogo = await leerCatalogo(tx);
  const destinos = ubicarColumnas(lote.encabezados, columnas);
  const { rows: filas } = await tx.query<{ numero: number; celdas: string[] }>(
    `select numero, celdas from fila_importacion where lote_id = $1 order by numero`,
    [loteId],
  );
  for (let i = 0; i < filas.length; i += BLOQUE_SQL) {
    const bloque = filas.slice(i, i + BLOQUE_SQL).map((f) => {
      const m = mapearFila(lote.encabezados, destinos, f.celdas, catalogo);
      return { numero: f.numero, datos: m.datos, origen: m.origen, obs: m.observaciones, rech: m.rechazada };
    });
    await tx.query(
      `update fila_importacion f
          set datos = x.datos, origen = x.origen, observaciones = x.obs,
              clase = case when x.rech then 'rechazada' end,
              pieza_id = null, candidatos = '[]', decision = null, decision_pieza_id = null
         from jsonb_to_recordset($2::jsonb) as x (numero int, datos jsonb, origen jsonb, obs jsonb, rech boolean)
        where f.lote_id = $1 and f.numero = x.numero`,
      [loteId, JSON.stringify(bloque)],
    );
  }
  // Sin estadísticas al día (miles de filas recién cargadas), el planificador cree que las tablas están vacías y la
  // clasificación elige nested loops: medido en el lab, 0,6 s con estadísticas contra más de 30 s sin ellas.
  await tx.query("analyze fila_importacion, identificador");
  await clasificar(tx, loteId);
  const conteos = await contar(tx, loteId);
  await tx.query(
    `update lote_importacion set plantilla_id = $2, columnas = $3, estado = 'listo', procesado_en = now(), conteos = $4
      where id = $1`,
    [loteId, p.plantillaId, JSON.stringify(columnas), conteos],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "lote_importacion",
    registroId: loteId,
    operacion: "editar",
    loteId,
    nuevo: { plantillaId: p.plantillaId, columnasMapeadas: columnas.filter((c) => c.destino).length, conteos },
  });
  return conteos;
}

export async function contar(bd: Pick<Tx, "query">, loteId: string) {
  const { rows } = await bd.query<{ clase: string; n: number }>(
    `select clase, count(*)::int as n from fila_importacion where lote_id = $1 and clase is not null group by clase`,
    [loteId],
  );
  return Object.fromEntries(rows.map((r) => [r.clase, r.n]));
}

// ---------------------------------------------------------------- clasificar (RF-32 a RF-34)

/**
 * Cada fila que no se rechazó es: actualización, si coincide por cualquiera de sus identificadores con UNA pieza
 * (RF-32); conflicto, si coincide con varias; posible duplicado, si repite un código de una fila anterior del mismo
 * lote o si un criterio de duplicado la empareja con una pieza (RF-33); y nueva, en otro caso. Todo en SQL, por
 * conjuntos: con miles de filas, ir fila por fila no cabe en un request.
 */
async function clasificar(tx: Tx, loteId: string) {
  await tx.query(
    `with ids as (
       select f.numero, (x ->> 'tipoId')::bigint as tipo_id, x ->> 'normalizado' as n, x ->> 'valor' as valor
         from fila_importacion f cross join lateral jsonb_array_elements(f.datos -> 'identificadores') x
        where f.lote_id = $1 and f.clase is distinct from 'rechazada'),
     coincide as (
       select ids.numero, array_agg(distinct i.pieza_id) as piezas,
              jsonb_agg(distinct jsonb_build_object('piezaId', i.pieza_id, 'fila', null,
                                                    'criterio', t.nombre || ': ' || i.valor_original)) as candidatos
         from ids
         join identificador i on i.tipo_id = ids.tipo_id and i.valor_normalizado = ids.n
         join pieza p on p.id = i.pieza_id and p.baja_en is null
         join tipo_identificador t on t.id = i.tipo_id
        group by ids.numero),
     repetida as (
       select numero, min(primera) as primera, min(t.nombre || ': ' || valor) as criterio
         from (select numero, tipo_id, valor, first_value(numero) over (partition by tipo_id, n order by numero) as primera
                 from ids) z
         join tipo_identificador t on t.id = z.tipo_id
        where primera <> numero
        group by numero),
     clase as (
       select f.numero,
              case when cardinality(c.piezas) > 1 then 'conflicto'
                   when r.numero is not null then 'duplicado'
                   when c.numero is not null then 'actualizacion'
                   else 'nueva' end as clase,
              case when cardinality(c.piezas) = 1 and r.numero is null then c.piezas[1] end as pieza_id,
              case when cardinality(c.piezas) > 1 then c.candidatos
                   when r.numero is not null then
                     jsonb_build_array(jsonb_build_object('piezaId', null, 'fila', r.primera,
                                                          'criterio', 'Repite el código ' || r.criterio))
                       || coalesce(c.candidatos, '[]')
                   else '[]' end as candidatos
         from fila_importacion f
         left join coincide c on c.numero = f.numero
         left join repetida r on r.numero = f.numero
        where f.lote_id = $1 and f.clase is distinct from 'rechazada')
     update fila_importacion f set clase = k.clase, pieza_id = k.pieza_id, candidatos = k.candidatos
       from clase k
      where f.lote_id = $1 and f.numero = k.numero`,
    [loteId],
  );
  await duplicadosPorCriterio(tx, loteId);
}

const SISTEMA: Record<string, [string, string]> = {
  denominacion: ["p.denominacion", "f.datos ->> 'denominacion'"],
  coleccion: ["p.coleccion_id::text", "f.datos ->> 'coleccionId'"],
  ubicacion: ["p.ubicacion_id::text", "f.datos ->> 'ubicacionId'"],
  regimen_tenencia: ["p.regimen_id::text", "f.datos ->> 'regimenId'"],
  estado: ["p.estado_id::text", "f.datos ->> 'estadoId'"],
};

/**
 * Los criterios de duplicado configurados (RF-33, RF-58), contra el catálogo, para las filas que siguen como nuevas.
 * No hay criterios precargados (P-06): sin criterios, solo cuentan los identificadores. Hasta 5 candidatos por fila.
 */
async function duplicadosPorCriterio(tx: Tx, loteId: string) {
  const { rows: criterios } = await tx.query<{
    campos: string[];
    comparacion: "exacta" | "similitud";
    umbral: string | null;
  }>(`select campos, comparacion, umbral::text from criterio_duplicado where activo order by id`);
  if (!criterios.length) return;
  const campos = await leerCampos(tx);
  for (const c of criterios) {
    // Las claves vienen del catálogo (^[a-z][a-z0-9_]*$): se pueden escribir en el SQL sin riesgo de inyección.
    const partes = c.campos.flatMap((clave) => {
      const campo = campos.get(clave);
      if (!campo || clave === "identificadores") return [];
      const [pieza, fila] =
        SISTEMA[clave] ??
        (campo.tipo === "termino"
          ? [
              `(select string_agg(a.termino_id::text, ',' order by a.termino_id) from asignacion_termino a
                 where a.pieza_id = p.id and a.campo_id = ${campo.id} and a.termino_id is not null)`,
              `(select string_agg(x, ',' order by x::bigint) from jsonb_array_elements_text(f.datos -> 'valores' -> '${clave}') x)`,
            ]
          : [`p.valores ->> '${clave}'`, `f.datos -> 'valores' ->> '${clave}'`]);
      return [{ etiqueta: campo.etiqueta, pieza, fila }];
    });
    if (!partes.length) continue;
    const comparable = (e: string) => `lower(public.matp_unaccent(coalesce(${e}, '')))`;
    const clavePieza = partes.map((p) => comparable(p.pieza)).join(` || '|' || `);
    const claveFila = partes.map((p) => comparable(p.fila)).join(` || '|' || `);
    const lleno = partes.map((p) => `coalesce(${p.fila}, '') <> ''`).join(" and ");
    const criterio = `Criterio: ${partes.map((p) => p.etiqueta).join(" + ")} (${
      c.comparacion === "exacta" ? "iguales" : `similitud ≥ ${c.umbral}`
    })`;

    let candidatos: string;
    if (c.comparacion === "exacta")
      candidatos = `select k.numero, p.id from (select f.numero, ${claveFila} as k from fila_importacion f
                      where f.lote_id = $1 and f.clase = 'nueva' and ${lleno}) k
                    join pieza p on p.baja_en is null and ${clavePieza} = k.k`;
    else if (partes.length === 1 && partes[0]!.pieza === "p.denominacion") {
      // Con el índice trigram de la denominación: `%` usa el umbral de la transacción (SET LOCAL, guía §1).
      await tx.query(`select set_config('pg_trgm.similarity_threshold', $1, true)`, [c.umbral]);
      candidatos = `select f.numero, p.id from fila_importacion f
                      join pieza p on p.baja_en is null
                       and lower(public.matp_unaccent(p.denominacion)) % ${claveFila}
                     where f.lote_id = $1 and f.clase = 'nueva' and ${lleno}`;
    } else
      candidatos = `select f.numero, p.id from fila_importacion f
                      join pieza p on p.baja_en is null and similarity(${clavePieza}, ${claveFila}) >= ${Number(c.umbral)}
                     where f.lote_id = $1 and f.clase = 'nueva' and ${lleno}`;

    await tx.query(
      `with c as (select numero, id, row_number() over (partition by numero order by id) as n from (${candidatos}) z),
            porFila as (select numero, jsonb_agg(jsonb_build_object('piezaId', id, 'fila', null, 'criterio', $2::text)) as cand
                          from c where n <= 5 group by numero)
       update fila_importacion f set clase = 'duplicado', candidatos = f.candidatos || porFila.cand
         from porFila where f.lote_id = $1 and f.numero = porFila.numero`,
      [loteId, criterio],
    );
  }
}
