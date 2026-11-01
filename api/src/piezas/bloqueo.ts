// Componente `piezas`: lectura con bloqueo de la pieza que se va a modificar. Lo usan todas las escrituras del componente.
import type { Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";

export interface PiezaBloqueada {
  denominacion: string;
  valores: Record<string, unknown>;
  coleccionId: number | null;
  regimenId: number | null;
  condicionesUso: string | null;
  estadoId: number | null;
  ubicacionId: number | null;
  revision: "pendiente" | "en_revision" | "validado" | null;
  modificadoEn: Date;
  bajaEn: Date | null;
  bajaMotivo: string | null;
}

/** Lee y bloquea la fila hasta el fin de la transacción. Una pieza dada de baja no se edita (RF-13). */
export async function bloquearActiva(tx: Tx, id: number) {
  const pieza = await bloquear(tx, id);
  if (pieza.bajaEn) throw new ErrorDeNegocio(409, "La pieza está dada de baja: restáurala para editarla");
  return pieza;
}

export async function bloquear(tx: Tx, id: number) {
  const { rows } = await tx.query<PiezaBloqueada>(
    `select denominacion, valores, coleccion_id::int as "coleccionId", regimen_id::int as "regimenId",
            condiciones_uso as "condicionesUso", estado_id::int as "estadoId", ubicacion_id::int as "ubicacionId",
            revision, modificado_en as "modificadoEn", baja_en as "bajaEn", baja_motivo as "bajaMotivo"
       from pieza where id = $1 for update`,
    [id],
  );
  if (!rows[0]) throw new ErrorDeNegocio(404, "La pieza no existe");
  return rows[0];
}

/** Toda escritura sobre la pieza o sus partes registra quién la modificó y cuándo (RF-14). */
export const marcarModificada = (tx: Tx, id: number, autorId: string) =>
  tx.query(`update pieza set modificado_por = $2, modificado_en = now() where id = $1`, [id, autorId]);
