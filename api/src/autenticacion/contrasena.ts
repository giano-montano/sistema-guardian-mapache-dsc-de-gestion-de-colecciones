// Componente `autenticacion`: cambiar la propia contraseña (RF-50). No usa la ruta de BetterAuth: así la contraseña
// nueva y su auditoría van en la misma transacción (D-17). El hash es el de BetterAuth, así que su inicio de sesión
// funciona igual.
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { pool, type Tx } from "../compartido/db";
import { registrarAuditoria } from "../auditoria/registrar";
import { ErrorDeNegocio } from "../http/errores";

// Límite de intentos con la contraseña actual equivocada: sin él, una sesión prestada sirve para adivinarla, y cada
// intento gasta CPU en el hash. El contador va en la tabla de rate limit de BetterAuth, con una clave propia.
const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60_000;
const claveIntentos = (usuarioId: string) => `cambiar-contrasena:${usuarioId}`;

/**
 * Verifica la actual, guarda la nueva y cierra las demás sesiones del usuario (no la de este request). Tras
 * cinco intentos fallidos, rechaza sin verificar hasta 15 minutos después del último.
 */
export async function cambiarContrasena(
  tx: Tx,
  usuarioId: string,
  datos: { actual: string; nueva: string },
  tokenSesion: string,
) {
  const ahora = Date.now();
  const { rows: intentos } = await tx.query<{ count: number }>(
    `select count from "rateLimit" where key = $1 and "lastRequest" > $2`,
    [claveIntentos(usuarioId), ahora - VENTANA_MS],
  );
  if ((intentos[0]?.count ?? 0) >= MAX_INTENTOS)
    throw new ErrorDeNegocio(403, "Demasiados intentos con la contraseña actual. Espera 15 minutos.");

  const { rows } = await tx.query<{ password: string | null }>(
    `select password from account where "userId" = $1 and "providerId" = 'credential' for update`,
    [usuarioId],
  );
  const hash = rows[0]?.password;
  if (!hash || !(await verifyPassword({ hash, password: datos.actual }))) {
    // Fuera de la transacción: el error la revierte, y el intento tiene que quedar contado.
    await pool.query(
      `insert into "rateLimit" (id, key, count, "lastRequest") values (gen_random_uuid()::text, $1, 1, $2)
       on conflict (key) do update
         set count = case when "rateLimit"."lastRequest" > $2 - $3 then "rateLimit".count + 1 else 1 end,
             "lastRequest" = $2`,
      [claveIntentos(usuarioId), ahora, VENTANA_MS],
    );
    throw new ErrorDeNegocio(400, "La contraseña actual no es correcta", [
      { campo: "actual", mensaje: "No es tu contraseña actual" },
    ]);
  }
  await tx.query(
    `update account set password = $2, "updatedAt" = now() where "userId" = $1 and "providerId" = 'credential'`,
    [usuarioId, await hashPassword(datos.nueva)],
  );
  await tx.query(`delete from session where "userId" = $1 and token <> $2`, [usuarioId, tokenSesion]);
  await tx.query(`delete from "rateLimit" where key = $1`, [claveIntentos(usuarioId)]);
  await registrarAuditoria(tx, {
    usuarioId,
    entidad: "usuario",
    registroId: usuarioId,
    operacion: "cambiar_contrasena",
  });
}
