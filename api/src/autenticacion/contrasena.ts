// Componente `autenticacion`: cambiar la propia contraseña (RF-50). No usa la ruta de BetterAuth: así la contraseña
// nueva y su auditoría van en la misma transacción (D-17). El hash es el de BetterAuth, así que su inicio de sesión
// funciona igual.
import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { Tx } from "../compartido/db";
import { registrarAuditoria } from "../auditoria/registrar";
import { ErrorDeNegocio } from "../http/errores";

/** Verifica la actual, guarda la nueva y cierra las demás sesiones del usuario (no la de este request). */
export async function cambiarContrasena(
  tx: Tx,
  usuarioId: string,
  datos: { actual: string; nueva: string },
  tokenSesion: string,
) {
  const { rows } = await tx.query<{ password: string | null }>(
    `select password from account where "userId" = $1 and "providerId" = 'credential' for update`,
    [usuarioId],
  );
  const hash = rows[0]?.password;
  if (!hash || !(await verifyPassword({ hash, password: datos.actual })))
    throw new ErrorDeNegocio(400, "La contraseña actual no es correcta", [
      { campo: "actual", mensaje: "No es tu contraseña actual" },
    ]);
  await tx.query(
    `update account set password = $2, "updatedAt" = now() where "userId" = $1 and "providerId" = 'credential'`,
    [usuarioId, await hashPassword(datos.nueva)],
  );
  await tx.query(`delete from session where "userId" = $1 and token <> $2`, [usuarioId, tokenSesion]);
  await registrarAuditoria(tx, {
    usuarioId,
    entidad: "usuario",
    registroId: usuarioId,
    operacion: "cambiar_contrasena",
  });
}
