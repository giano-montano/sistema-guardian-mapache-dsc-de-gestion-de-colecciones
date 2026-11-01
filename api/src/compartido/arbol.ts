// Jerarquías guardadas como `padre_id` en la misma tabla (términos, colecciones, ubicaciones).
import type { Tx } from "./db";

/**
 * Verdadero si `padreId` es `id` o uno de sus descendientes: ponerlo como padre cerraría un ciclo. La CTE recorre los
 * ancestros del padre propuesto buscando a `id`.
 */
export async function cerrariaCiclo(
  tx: Pick<Tx, "query">,
  tabla: "termino" | "coleccion" | "ubicacion",
  id: number,
  padreId: number,
) {
  const { rowCount } = await tx.query(
    `with recursive ancestros(id, padre_id) as (
       select id, padre_id from ${tabla} where id = $1
       union
       select t.id, t.padre_id from ${tabla} t join ancestros a on t.id = a.padre_id
     )
     select 1 from ancestros where id = $2`,
    [padreId, id],
  );
  return Boolean(rowCount);
}
