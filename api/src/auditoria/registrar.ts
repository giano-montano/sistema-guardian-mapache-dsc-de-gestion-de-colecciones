// Componente `auditoria` (RNF-10, RNF-11): cada componente que escribe lo llama dentro de su MISMA transacción
// (D-17). Recibe un `Tx`, no el pool, para que no se pueda auditar fuera de la transacción: si la escritura
// se revierte, su registro también.
import type { Tx } from "../compartido/db";

export interface EntradaAuditoria {
  /** null: operación del sistema (por ejemplo, el administrador inicial). */
  usuarioId: string | null;
  entidad: string;
  registroId: string | number;
  operacion:
    | "crear"
    | "editar"
    | "baja"
    | "restaurar"
    | "activar"
    | "desactivar"
    | "cambiar_rol"
    | "eliminar"
    | "normalizar"
    | "corregir"
    | "importar"
    | "restablecer_contrasena"
    | "cambiar_contrasena"
    | "aprobar"
    | "cancelar"
    | "decidir";
  anterior?: Record<string, unknown>;
  nuevo?: Record<string, unknown>;
  motivo?: string;
  /** El lote de importación que hizo el cambio (guía §2). */
  loteId?: string;
}

export async function registrarAuditoria(tx: Tx, e: EntradaAuditoria) {
  await tx.query(
    `insert into auditoria (usuario_id, entidad, registro_id, operacion, valor_anterior, valor_nuevo, motivo, lote_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      e.usuarioId,
      e.entidad,
      String(e.registroId),
      e.operacion,
      e.anterior ?? null,
      e.nuevo ?? null,
      e.motivo ?? null,
      e.loteId ?? null,
    ],
  );
}

/** Varios registros en una sola sentencia, para las operaciones que tocan muchas piezas a la vez (RF-21). */
export async function registrarAuditoriaEnLote(tx: Tx, entradas: EntradaAuditoria[]) {
  if (!entradas.length) return;
  await tx.query(
    `insert into auditoria (usuario_id, entidad, registro_id, operacion, valor_anterior, valor_nuevo, motivo)
     select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::jsonb[], $6::jsonb[], $7::text[])`,
    [
      entradas.map((e) => e.usuarioId),
      entradas.map((e) => e.entidad),
      entradas.map((e) => String(e.registroId)),
      entradas.map((e) => e.operacion),
      entradas.map((e) => (e.anterior ? JSON.stringify(e.anterior) : null)),
      entradas.map((e) => (e.nuevo ? JSON.stringify(e.nuevo) : null)),
      entradas.map((e) => e.motivo ?? null),
    ],
  );
}

/** Lo que cambió entre el estado actual y el nuevo, para auditar solo eso (D-17). `cambio` es falso si nada cambió. */
export function diferencias<T extends Record<string, unknown>>(actual: T, nuevo: Partial<T>) {
  const anterior: Record<string, unknown> = {};
  const despues: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(nuevo)) {
    if (v === undefined || JSON.stringify(v) === JSON.stringify(actual[k])) continue;
    anterior[k] = actual[k];
    despues[k] = v;
  }
  return { anterior, nuevo: despues, cambio: Object.keys(despues).length > 0 };
}
