// Componente `auditoria` (RNF-10, RNF-11): cada componente que escribe lo llama dentro de su MISMA transacción
// (D-17). Recibe un `Tx`, no el pool, para que no se pueda auditar fuera de la transacción: si la escritura
// se revierte, su registro también.
import type { Tx } from "../compartido/db";

export interface EntradaAuditoria {
  /** null: operación del sistema (por ejemplo, el administrador inicial). */
  usuarioId: string | null;
  entidad: string;
  registroId: string | number;
  operacion: "crear" | "editar" | "baja" | "restaurar" | "activar" | "desactivar" | "cambiar_rol";
  anterior?: Record<string, unknown>;
  nuevo?: Record<string, unknown>;
  motivo?: string;
}

export async function registrarAuditoria(tx: Tx, e: EntradaAuditoria) {
  await tx.query(
    `insert into auditoria (usuario_id, entidad, registro_id, operacion, valor_anterior, valor_nuevo, motivo)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [e.usuarioId, e.entidad, String(e.registroId), e.operacion, e.anterior ?? null, e.nuevo ?? null, e.motivo ?? null],
  );
}
