// Componente `piezas`: lo que una importación deja en la pieza además de la ficha (RF-37, RF-40, RF-21). Lo llama
// `importacion` al aplicar una fila, en la misma transacción que la escritura de la ficha.
import { registrarAuditoria } from "../auditoria/registrar";
import type { Tx } from "../compartido/db";

export interface Importada {
  loteId: string;
  archivo: string;
  fila: number;
  /** Todas las celdas con valor de la fila, como [encabezado, valor]: ningún valor del archivo se pierde (RF-37). */
  origen: [string, string][];
  /** Valores de campos con tesauro que no coinciden con ningún término: quedan para normalizar (RF-21). */
  historicos: { campoId: number; valor: string }[];
}

/**
 * Agrega los datos de origen del lote, los valores históricos sin término y deja la pieza pendiente de curación
 * (RF-40): lo que trae un Excel se revisa antes de darlo por bueno.
 */
export async function completarImportada(tx: Tx, piezaId: number, i: Importada, autorId: string) {
  const entrada = { loteId: i.loteId, archivo: i.archivo, fila: i.fila, en: new Date().toISOString(), datos: i.origen };
  const { rows } = await tx.query<{ revision: string | null }>(
    `update pieza p set datos_origen = p.datos_origen || jsonb_build_array($2::jsonb), revision = 'pendiente',
            validado_por = null, validado_en = null, modificado_por = $3, modificado_en = now()
       from (select revision from pieza where id = $1) antes
      where p.id = $1 returning antes.revision`,
    [piezaId, entrada, autorId],
  );
  if (i.historicos.length)
    await tx.query(
      `insert into asignacion_termino (pieza_id, campo_id, valor_original)
       select $1, h.campo_id, h.valor from unnest($2::bigint[], $3::text[]) as h (campo_id, valor)
        where not exists (select 1 from asignacion_termino a
                           where a.pieza_id = $1 and a.campo_id = h.campo_id and a.valor_original = h.valor)`,
      [piezaId, i.historicos.map((h) => h.campoId), i.historicos.map((h) => h.valor)],
    );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "importar",
    loteId: i.loteId,
    anterior: { revision: rows[0]?.revision ?? null },
    nuevo: {
      revision: "pendiente",
      origen: { archivo: i.archivo, fila: i.fila },
      historicos: i.historicos.map((h) => h.valor),
    },
  });
}
