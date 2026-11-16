// Componente `ia`: el índice de embeddings de las piezas (RIA-02, D-02, D-04). Se actualiza a pedido, por bloques que
// se pueden retomar: nada corre después de responder (guía §1). Una pieza nueva o cambiada queda pendiente hasta la
// próxima actualización.
//
// El texto de cada pieza lleva la denominación y los campos de la ficha, menos los que algún rol tiene ocultos (RF-57):
// así la similitud no deja inferir nada oculto. Nunca lleva los datos de origen ni las condiciones de uso (RNF-18).
// Si cambia lo que se oculta o los campos de la ficha, cambia la firma: los vectores viejos dejan de usarse y quedan
// pendientes.
import { createHash } from "node:crypto";
import { registrarAuditoria } from "../auditoria/registrar";
import { pool, transaccion } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { proveedor } from "./proveedores";

const BLOQUE = 50;
/** Cuánto se empiezan bloques nuevos (guía §1); la última llamada al proveedor termina dentro de `config.ia().limite`. */
const PRESUPUESTO_MS = 15_000;
/** Tope del texto de una pieza: bge-m3 admite unos 8 000 tokens y un texto largo no debe trabar el índice. */
const MAX_TEXTO = 6_000;

/** Los campos de la ficha y lo que algún rol oculta, resumidos: lo que decide qué entra en el texto de cada pieza. */
export const FIRMA = `(select md5(coalesce(string_agg(x, '|' order by x), ''))
    from (select 'o:' || clave as x from (select distinct clave from visibilidad_rol) o
          union all
          select 'c:' || clave || ':' || etiqueta || ':' || orden from campo_ficha where activo and tipo <> 'sistema') s)`;

/** Pendiente: sin vector, con otro modelo, con otra firma o modificada después de calcularlo. */
const PENDIENTE = `p.baja_en is null
  and (e.pieza_id is null or e.modelo <> $1 or e.firma <> ${FIRMA} or e.version < p.modificado_en)`;

export async function estadoIndice(modelo: string) {
  const { rows } = await pool.query<{ piezas: number; pendientes: number }>(
    `select count(*)::int as piezas, count(*) filter (where ${PENDIENTE})::int as pendientes
       from pieza p left join embedding_pieza e on e.pieza_id = p.id
      where p.baja_en is null`,
    [modelo],
  );
  const { piezas, pendientes } = rows[0]!;
  return { modelo, piezas, indexadas: piezas - pendientes, pendientes };
}

/** El texto de cada pieza para su embedding, con los campos que ningún rol tiene ocultos. */
export async function textosDePiezas(ids: number[]) {
  const { rows } = await pool.query<{ id: number; partes: string[] }>(
    `with ocultos as (select distinct clave from visibilidad_rol),
          campos as (select * from campo_ficha c where c.activo and c.tipo <> 'sistema'
                       and not exists (select 1 from ocultos o where o.clave = c.clave))
     select p.id::int,
            array_remove(array[
              'Denominación: ' || p.denominacion,
              case when not exists (select 1 from ocultos where clave = 'coleccion') and p.coleccion_id is not null
                   then 'Colección: ' || public.matp_ruta_coleccion(p.coleccion_id) end
            ] || array(
              select c.etiqueta || ': ' || case c.tipo
                when 'termino' then (select string_agg(coalesce(t.etiqueta, a.valor_original), ', ' order by a.id)
                                       from asignacion_termino a left join termino t on t.id = a.termino_id
                                      where a.pieza_id = p.id and a.campo_id = c.id)
                when 'diccionario' then (select v.etiqueta from valor_diccionario v where v.id = (p.valores ->> c.clave)::bigint)
                when 'si_no' then case p.valores ->> c.clave when 'true' then 'sí' when 'false' then 'no' end
                else p.valores ->> c.clave end
                from campos c order by c.orden
            ), null) as partes
       from pieza p where p.id = any($1::bigint[])`,
    [ids],
  );
  // Un campo sin valor da null («Etiqueta: » || null) y array_remove lo saca; uno con texto vacío se saca aquí.
  return new Map(
    rows.map((r) => [
      r.id,
      r.partes
        .filter((x) => !x.endsWith(": "))
        .join(".\n")
        .slice(0, MAX_TEXTO),
    ]),
  );
}

const huella = (texto: string) => createHash("md5").update(texto).digest("hex");

interface FilaPendiente {
  id: number;
  version: string;
  huella: string | null;
  modelo: string | null;
  firma: string;
}

/** Lo que hace falta saber de cada pieza para decidir si se recalcula su vector: la versión leída, la huella y la firma. */
const SELECCION = `select p.id::int, p.modificado_en::text as version, e.huella, e.modelo, ${FIRMA} as firma
         from pieza p left join embedding_pieza e on e.pieza_id = p.id`;

/**
 * Calcula (o marca al día) el índice de un grupo de piezas pendientes y devuelve cuántos vectores nuevos se pidieron.
 * Si el texto de una pieza no cambió (solo cambió otra cosa, como su ubicación), no se vuelve a pedir el vector.
 * Cada vector guarda la versión de la pieza que se leyó (como texto: `Date` perdería los microsegundos): si alguien la
 * edita mientras tanto, vuelve a quedar pendiente. Todo en una transacción con su auditoría.
 */
async function indexarFilas(
  filas: FilaPendiente[],
  ia: ReturnType<typeof proveedor>,
  autorId: string,
  registroId = "indice",
) {
  const textos = await textosDePiezas(filas.map((r) => r.id));
  const cambiadas = filas.filter(
    (r) => r.modelo !== ia.modeloEmbeddings || r.huella !== huella(textos.get(r.id) ?? ""),
  );
  const vectores = cambiadas.length ? await ia.embeddings(cambiadas.map((r) => textos.get(r.id) ?? "")) : [];
  await transaccion(async (tx) => {
    for (const [i, r] of cambiadas.entries())
      await tx.query(
        `insert into embedding_pieza (pieza_id, vector, modelo, huella, firma, version)
         values ($1, $2::vector, $3, $4, $5, $6::timestamptz)
         on conflict (pieza_id) do update
           set vector = excluded.vector, modelo = excluded.modelo, huella = excluded.huella,
               firma = excluded.firma, version = excluded.version`,
        [r.id, JSON.stringify(vectores[i]), ia.modeloEmbeddings, huella(textos.get(r.id) ?? ""), r.firma, r.version],
      );
    for (const r of filas.filter((r) => !cambiadas.includes(r)))
      await tx.query(`update embedding_pieza set firma = $2, version = $3::timestamptz where pieza_id = $1`, [
        r.id,
        r.firma,
        r.version,
      ]);
    if (cambiadas.length)
      await registrarAuditoria(tx, {
        usuarioId: autorId,
        entidad: "embedding_pieza",
        registroId,
        operacion: "editar",
        nuevo: { modelo: ia.modeloEmbeddings, piezas: cambiadas.map((r) => r.id) },
      });
  });
  return cambiadas.length;
}

/**
 * Indexa piezas pendientes durante unos segundos y devuelve el estado. Dos llamadas a la vez repiten trabajo, pero el
 * resultado es el mismo.
 */
export async function actualizarIndice(autorId: string) {
  const inicio = Date.now();
  const ia = proveedor(); // con el plazo total de la respuesta (config.ia().limite)
  let calculadas = 0;
  while (Date.now() - inicio < PRESUPUESTO_MS) {
    const { rows } = await pool.query<FilaPendiente>(`${SELECCION} where ${PENDIENTE} order by p.id limit ${BLOQUE}`, [
      ia.modeloEmbeddings,
    ]);
    if (!rows.length) break;
    calculadas += await indexarFilas(rows, ia, autorId);
  }
  return { ...(await estadoIndice(ia.modeloEmbeddings)), calculadas };
}

/**
 * Indexa una sola pieza, la que acaba de guardarse (EI-03): una llamada al proveedor como máximo y nada si su vector
 * ya está al día. `indexada` dice si la pieza quedó al día en el índice (falso si está dada de baja); una pieza que no
 * existe es 404. La auditoría queda con el id de la pieza como registro, para poder filtrarla.
 */
export async function indexarPieza(piezaId: number, autorId: string) {
  const ia = proveedor();
  // $1 es el modelo, que usa PENDIENTE; el id va como $2.
  const pendiente = () =>
    pool.query<FilaPendiente>(`${SELECCION} where p.id = $2 and ${PENDIENTE}`, [ia.modeloEmbeddings, piezaId]);
  const { rows } = await pendiente();
  if (rows.length) await indexarFilas(rows, ia, autorId, String(piezaId));
  // Lo que cuenta es el estado después: al día solo si está activa y ya no queda pendiente (la leída pudo cambiar).
  const { rows: activa } = await pool.query(`select 1 from pieza where id = $1 and baja_en is null`, [piezaId]);
  if (!activa.length) {
    const { rowCount } = await pool.query(`select 1 from pieza where id = $1`, [piezaId]);
    if (!rowCount) throw new ErrorDeNegocio(404, "La pieza no existe");
    return { indexada: false };
  }
  return { indexada: (await pendiente()).rows.length === 0 };
}
