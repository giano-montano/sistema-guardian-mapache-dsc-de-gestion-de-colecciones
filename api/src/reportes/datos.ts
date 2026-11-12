// Componente `reportes`: los datos de los reportes (RF-45 a RF-47) y las filas para exportar (RF-48, RF-49), con la
// visibilidad del rol (RF-57): una columna de un campo oculto no se genera. Solo lee: usa el pool.
//
// Las exportaciones recorren las piezas por bloques con keyset (`id > último`), nunca todas en memoria a la vez: con
// 20 000 piezas, la memoria se mantiene acotada y el CSV sale en streaming (guía §1).
import {
  ETIQUETAS_REVISION,
  type PiezaReporte,
  type ReporteAgrupado,
  type ReporteIncompletas,
  type ReporteInventario,
  type ResumenReporte,
} from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";
import { conDescendientes } from "../consulta/filtros";
import { ErrorDeNegocio } from "../http/errores";
import type { Principal } from "../http/tipos";

const BLOQUE = 1000;

/** Las condiciones del reporte: activas, y de la colección con sus subcolecciones si se filtra. */
export async function alcance(coleccionId: number | undefined, principal: Principal) {
  if (coleccionId !== undefined && principal.ocultos.has("coleccion"))
    throw new ErrorDeNegocio(400, "No existe el filtro «coleccionId»");
  const condiciones = ["p.baja_en is null"];
  const params: unknown[] = [];
  const filtros: string[] = [];
  if (coleccionId !== undefined) {
    const { rows } = await pool.query<{ ruta: string | null }>(`select public.matp_ruta_coleccion($1) as ruta`, [
      coleccionId,
    ]);
    if (!rows[0]?.ruta) throw new ErrorDeNegocio(404, "La colección no existe");
    params.push(coleccionId);
    condiciones.push(`p.coleccion_id in ${conDescendientes("coleccion").replace("$?", "$1")}`);
    filtros.push(`Colección: ${rows[0].ruta} (con sus subcolecciones)`);
  }
  return { condiciones, params, filtros: filtros.length ? filtros : ["Todas las piezas activas"] };
}

type Alcance = Awaited<ReturnType<typeof alcance>>;
type Pieza = z.infer<typeof PiezaReporte>;
export type PiezaDeReporte = Pieza & { faltantes?: string[] };

const COLUMNAS_PIEZA = `p.id::int, p.denominacion,
  (select string_agg(t.nombre || ': ' || i.valor_original, ' · ' order by t.orden, i.id)
     from identificador i join tipo_identificador t on t.id = i.tipo_id where i.pieza_id = p.id) as identificadores,
  public.matp_ruta_coleccion(p.coleccion_id) as coleccion,
  (select etiqueta from valor_diccionario v where v.id = p.estado_id) as estado,
  public.matp_ruta_ubicacion(p.ubicacion_id) as ubicacion`;

/** Quita lo que el rol no ve de una pieza del reporte (RF-57). */
export function sinOcultos<T extends Pieza>(p: T, ocultos: ReadonlySet<string>): T {
  return {
    ...p,
    identificadores: ocultos.has("identificadores") ? null : p.identificadores,
    coleccion: ocultos.has("coleccion") ? null : p.coleccion,
    estado: ocultos.has("estado") ? null : p.estado,
    ubicacion: ocultos.has("ubicacion") ? null : p.ubicacion,
  };
}

const ahora = () => new Date().toISOString();

/**
 * Las cifras del alcance en una sola pasada: cuántas piezas, cuántas incompletas (sin contar los campos que el rol no
 * ve) y cuántas sin colección, estado o ubicación. Lo que el rol no ve sale null (RF-57).
 */
export async function resumen(a: Alcance, principal: Principal): Promise<z.infer<typeof ResumenReporte>> {
  const n = a.params.length;
  const { rows } = await pool.query<{
    piezas: number;
    incompletas: number;
    sin_coleccion: number;
    sin_estado: number;
    sin_ubicacion: number;
  }>(
    `select count(*)::int as piezas,
            count(*) filter (where exists (select 1 from pieza_faltante pf
                                            where pf.pieza_id = p.id and not pf.clave = any($${n + 1}::text[])))::int
              as incompletas,
            count(*) filter (where p.coleccion_id is null)::int as sin_coleccion,
            count(*) filter (where p.estado_id is null)::int as sin_estado,
            count(*) filter (where p.ubicacion_id is null)::int as sin_ubicacion
       from pieza p where ${a.condiciones.join(" and ")}`,
    [...a.params, [...principal.ocultos]],
  );
  const c = rows[0]!;
  const visible = (clave: string, valor: number) => (principal.ocultos.has(clave) ? null : valor);
  return {
    piezas: c.piezas,
    incompletas: c.incompletas,
    sinColeccion: visible("coleccion", c.sin_coleccion),
    sinEstado: visible("estado", c.sin_estado),
    sinUbicacion: visible("ubicacion", c.sin_ubicacion),
  };
}

// ---------------------------------------------------------------- inventario (RF-45)

/** Cuántas piezas tiene cada colección del alcance, de mayor a menor. Null si el rol no ve la colección (RF-57). */
export async function porColeccion(a: Alcance, principal: Principal) {
  if (principal.ocultos.has("coleccion")) return null;
  const { rows } = await pool.query<{ coleccion: string | null; total: number }>(
    `select public.matp_ruta_coleccion(p.coleccion_id) as coleccion, count(*)::int as total
       from pieza p where ${a.condiciones.join(" and ")}
      group by p.coleccion_id order by 2 desc, 1 nulls last`,
    a.params,
  );
  return rows;
}

export async function inventario(
  a: Alcance,
  pagina: number,
  tamano: number,
  principal: Principal,
): Promise<z.infer<typeof ReporteInventario>> {
  const [{ rows }, cifras, colecciones] = await Promise.all([
    pool.query<Pieza>(
      `select ${COLUMNAS_PIEZA} from pieza p where ${a.condiciones.join(" and ")}
        order by p.id limit $${a.params.length + 1} offset $${a.params.length + 2}`,
      [...a.params, tamano, (pagina - 1) * tamano],
    ),
    resumen(a, principal),
    porColeccion(a, principal),
  ]);
  return {
    titulo: "Inventario",
    generadoEn: ahora(),
    filtros: a.filtros,
    total: cifras.piezas,
    resumen: cifras,
    porColeccion: colecciones,
    pagina,
    tamano,
    piezas: rows.map((p) => sinOcultos(p, principal.ocultos)),
  };
}

/** Todas las piezas del alcance, por bloques, para descargar el inventario. */
export async function* piezasDelAlcance(a: Alcance, extra = "") {
  let despues = 0;
  for (;;) {
    const { rows } = await pool.query<Pieza & Record<string, unknown>>(
      `select ${COLUMNAS_PIEZA}${extra} from pieza p
        where ${a.condiciones.join(" and ")} and p.id > $${a.params.length + 1}
        order by p.id limit ${BLOQUE}`,
      [...a.params, despues],
    );
    if (!rows.length) return;
    yield rows;
    despues = rows.at(-1)!.id;
  }
}

// ---------------------------------------------------------------- por estado y por ubicación (RF-46)

export async function agrupado(
  por: "estados" | "ubicaciones",
  a: Alcance,
  principal: Principal,
): Promise<z.infer<typeof ReporteAgrupado>> {
  const clave = por === "estados" ? "estado" : "ubicacion";
  if (principal.ocultos.has(clave))
    throw new ErrorDeNegocio(403, "Tu rol no ve ese campo: no puedes generar este reporte");
  const [id, grupo] =
    por === "estados"
      ? ["p.estado_id", "(select etiqueta from valor_diccionario v where v.id = p.estado_id)"]
      : ["p.ubicacion_id", "public.matp_ruta_ubicacion(p.ubicacion_id)"];
  const [{ rows }, cifras] = await Promise.all([
    pool.query<{ id: number | null; grupo: string | null; total: number }>(
      `select ${id}::int as id, ${grupo} as grupo, count(*)::int as total from pieza p
        where ${a.condiciones.join(" and ")}
        group by 1, 2 order by 2 nulls last`,
      a.params,
    ),
    resumen(a, principal),
  ]);
  return {
    titulo: por === "estados" ? "Piezas por estado" : "Piezas por ubicación",
    generadoEn: ahora(),
    filtros: a.filtros,
    total: rows.reduce((n, g) => n + g.total, 0),
    resumen: cifras,
    grupos: rows,
  };
}

// ---------------------------------------------------------------- información incompleta (RF-47)

/** Lo que falta de cada pieza, sin nombrar los campos que el rol no ve. */
const FALTANTES = `array(select pf.etiqueta from pieza_faltante pf where pf.pieza_id = p.id
                         and not pf.clave = any($OCULTOS::text[]) order by pf.orden) as faltantes`;

/** La cabecera del reporte de incompletas y la completitud por colección (RF-47). */
export async function completitud(a: Alcance, principal: Principal) {
  const ocultos = [...principal.ocultos];
  const n = a.params.length;
  // Si el rol no ve la colección, una sola fila con todo: agrupar por una colección sin nombre no dice nada.
  const sinColeccion = principal.ocultos.has("coleccion");
  const consulta = pool.query<{ coleccion: string | null; piezas: number; incompletas: number }>(
    `select ${sinColeccion ? "null" : "public.matp_ruta_coleccion(p.coleccion_id)"} as coleccion, count(*)::int as piezas,
            count(*) filter (where exists (select 1 from pieza_faltante pf
                                            where pf.pieza_id = p.id and not pf.clave = any($${n + 1}::text[])))::int
              as incompletas
       from pieza p where ${a.condiciones.join(" and ")}
      group by ${sinColeccion ? "()" : "p.coleccion_id"} order by 1 nulls last`,
    [...a.params, ocultos],
  );
  const [{ rows }, cifras] = await Promise.all([consulta, resumen(a, principal)]);
  return {
    titulo: "Piezas con información incompleta",
    generadoEn: ahora(),
    filtros: a.filtros,
    total: rows.reduce((t, c) => t + c.incompletas, 0),
    resumen: cifras,
    completitud: rows.map((c) => ({
      ...c,
      // Completitud: la parte de las piezas de la colección que no tiene faltantes.
      porcentaje: c.piezas ? Math.round((1000 * (c.piezas - c.incompletas)) / c.piezas) / 10 : 100,
    })),
  };
}

export async function incompletas(
  a: Alcance,
  pagina: number,
  tamano: number,
  principal: Principal,
): Promise<z.infer<typeof ReporteIncompletas>> {
  const ocultos = [...principal.ocultos];
  const n = a.params.length;
  const condicion = `${a.condiciones.join(" and ")}
    and exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id and not pf.clave = any($${n + 1}::text[]))`;
  const [cabecera, piezas] = await Promise.all([
    completitud(a, principal),
    pool.query<Pieza & { faltantes: string[] }>(
      `select ${COLUMNAS_PIEZA}, ${FALTANTES.replace("$OCULTOS", `$${n + 1}`)} from pieza p where ${condicion}
        order by p.id limit $${n + 2} offset $${n + 3}`,
      [...a.params, ocultos, tamano, (pagina - 1) * tamano],
    ),
  ]);
  return {
    ...cabecera,
    pagina,
    tamano,
    piezas: piezas.rows.map((p) => sinOcultos(p, principal.ocultos)),
  };
}

/** Las piezas incompletas del alcance, por bloques, con sus faltantes, para descargar el reporte. */
export async function* incompletasDelAlcance(a: Alcance, principal: Principal) {
  const ocultos = [...principal.ocultos];
  const alcanceIncompletas = {
    ...a,
    condiciones: [
      ...a.condiciones,
      `exists (select 1 from pieza_faltante pf where pf.pieza_id = p.id and not pf.clave = any($${a.params.length + 1}::text[]))`,
    ],
    params: [...a.params, ocultos],
  };
  yield* piezasDelAlcance(alcanceIncompletas, `, ${FALTANTES.replace("$OCULTOS", `$${a.params.length + 1}`)}`);
}

// ---------------------------------------------------------------- la pieza completa (RF-48, RF-49)

export interface Columna {
  titulo: string;
  valor: (fila: FilaCompleta) => string;
}

interface FilaCompleta {
  id: number;
  denominacion: string;
  valores: Record<string, unknown>;
  condiciones_uso: string | null;
  revision: string | null;
  baja_en: Date | null;
  baja_motivo: string | null;
  creado_en: Date;
  modificado_en: Date;
  coleccion: string | null;
  regimen: string | null;
  estado: string | null;
  ubicacion: string | null;
  identificadores: Record<string, string>;
  terminos: Record<string, string>;
}

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/**
 * Las columnas de la exportación completa: los identificadores (una por tipo), los campos del sistema y cada campo de
 * la ficha, con sus valores como se leen (la etiqueta del diccionario, los términos). Sin lo que el rol no ve.
 */
export async function columnasCompletas(principal: Principal, conBajas: boolean): Promise<Columna[]> {
  const oculto = (clave: string) => principal.ocultos.has(clave);
  const [campos, tipos, valores] = await Promise.all([
    pool.query<{ id: number; clave: string; etiqueta: string; tipo: string }>(
      `select id::int, clave, etiqueta, tipo from campo_ficha order by orden, id`,
    ),
    pool.query<{ id: number; nombre: string }>(`select id::int, nombre from tipo_identificador order by orden, id`),
    pool.query<{ id: number; etiqueta: string }>(`select id::int, etiqueta from valor_diccionario`),
  ]);
  const etiquetaDe = new Map(valores.rows.map((v) => [v.id, v.etiqueta]));
  const columnas: Columna[] = [{ titulo: "Id interno", valor: (f) => String(f.id) }];
  if (!oculto("identificadores"))
    for (const t of tipos.rows) columnas.push({ titulo: t.nombre, valor: (f) => f.identificadores[t.id] ?? "" });
  columnas.push({ titulo: "Denominación", valor: (f) => f.denominacion });
  if (!oculto("coleccion")) columnas.push({ titulo: "Colección", valor: (f) => texto(f.coleccion) });
  if (!oculto("regimen_tenencia"))
    columnas.push(
      { titulo: "Régimen de tenencia", valor: (f) => texto(f.regimen) },
      { titulo: "Condiciones de uso", valor: (f) => texto(f.condiciones_uso) },
    );
  if (!oculto("estado")) columnas.push({ titulo: "Estado de la pieza", valor: (f) => texto(f.estado) });
  if (!oculto("ubicacion")) columnas.push({ titulo: "Ubicación", valor: (f) => texto(f.ubicacion) });
  for (const c of campos.rows) {
    if (c.tipo === "sistema" || oculto(c.clave)) continue;
    columnas.push({
      titulo: c.etiqueta,
      valor: (f) => {
        if (c.tipo === "termino") return f.terminos[c.id] ?? "";
        const v = f.valores[c.clave];
        if (c.tipo === "diccionario") return typeof v === "number" ? (etiquetaDe.get(v) ?? "") : "";
        if (c.tipo === "si_no") return v === true ? "Sí" : v === false ? "No" : "";
        return texto(v);
      },
    });
  }
  columnas.push(
    {
      titulo: "Curación",
      valor: (f) => (f.revision ? ETIQUETAS_REVISION[f.revision as keyof typeof ETIQUETAS_REVISION] : ""),
    },
    { titulo: "Registrada", valor: (f) => fecha(f.creado_en) },
    { titulo: "Último cambio", valor: (f) => fecha(f.modificado_en) },
  );
  if (conBajas)
    columnas.push(
      { titulo: "Dada de baja", valor: (f) => fecha(f.baja_en) },
      { titulo: "Motivo de la baja", valor: (f) => texto(f.baja_motivo) },
    );
  return columnas;
}

/** Las piezas que cumplen las condiciones, completas y por bloques de 1 000. */
export async function* piezasCompletas(condiciones: string[], params: unknown[]) {
  let despues = 0;
  for (;;) {
    const { rows } = await pool.query<FilaCompleta>(
      `select p.id::int, p.denominacion, p.valores, p.condiciones_uso, p.revision, p.baja_en, p.baja_motivo,
              p.creado_en, p.modificado_en,
              public.matp_ruta_coleccion(p.coleccion_id) as coleccion,
              (select nombre from regimen_tenencia r where r.id = p.regimen_id) as regimen,
              (select etiqueta from valor_diccionario v where v.id = p.estado_id) as estado,
              public.matp_ruta_ubicacion(p.ubicacion_id) as ubicacion,
              coalesce((select jsonb_object_agg(x.tipo_id, x.valores) from (
                          select i.tipo_id, string_agg(i.valor_original, ' | ' order by i.id) as valores
                            from identificador i where i.pieza_id = p.id group by i.tipo_id) x), '{}') as identificadores,
              coalesce((select jsonb_object_agg(x.campo_id, x.etiquetas) from (
                          select a.campo_id, string_agg(coalesce(t.etiqueta, a.valor_original), ', ' order by a.id) as etiquetas
                            from asignacion_termino a left join termino t on t.id = a.termino_id
                           where a.pieza_id = p.id group by a.campo_id) x), '{}') as terminos
         from pieza p
        where ${[...condiciones, `p.id > $${params.length + 1}`].join(" and ")}
        order by p.id limit ${BLOQUE}`,
      [...params, despues],
    );
    if (!rows.length) return;
    yield rows;
    despues = rows.at(-1)!.id;
  }
}
