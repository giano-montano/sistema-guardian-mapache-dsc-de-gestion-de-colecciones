// Componente `acceso`: administración de usuarios (RF-51, RF-53).
// PROTOTIPO DE ARQUITECTURA: crear, activar o desactivar y cambiar el rol. Faltan editar el nombre y
// restablecer la contraseña (RF-51), y crear o editar roles y permisos (RF-52).
//
// Los usuarios se insertan por SQL, no con la API de BetterAuth, para que el alta y su auditoría vayan en la
// misma transacción (D-17). El hash es el de BetterAuth, así que su inicio de sesión funciona igual.
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { UsuarioCambios, UsuarioNuevo } from "@matp/esquemas";
import type { z } from "zod";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { registrarAuditoria } from "../auditoria/registrar";
import { ErrorDeNegocio } from "../http/errores";

export async function crearUsuario(tx: Tx, datos: z.infer<typeof UsuarioNuevo>, autorId: string | null) {
  const rol = await tx.query(`select 1 from rol where id = $1`, [datos.rolId]);
  if (!rol.rowCount) throw new ErrorDeNegocio(422, "El rol no existe");
  const id = randomUUID();
  try {
    // BetterAuth exige un correo único; el museo inicia sesión con el usuario, así que es uno reservado.
    await tx.query(
      `insert into "user" (id, name, email, "emailVerified", username, rol_id) values ($1, $2, $3, false, $4, $5)`,
      [id, datos.nombre, `${datos.usuario}@usuarios.invalid`, datos.usuario, datos.rolId],
    );
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `El usuario «${datos.usuario}» ya existe`);
    throw e;
  }
  await tx.query(
    `insert into account (id, "accountId", "providerId", "userId", password, "updatedAt")
     values ($1, $2, 'credential', $2, $3, now())`,
    [randomUUID(), id, await hashPassword(datos.contrasena)],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "usuario",
    registroId: id,
    operacion: "crear",
    nuevo: { nombre: datos.nombre, usuario: datos.usuario, rolId: datos.rolId, activo: true },
  });
  return id;
}

export async function cambiarUsuario(tx: Tx, id: string, cambios: z.infer<typeof UsuarioCambios>, autorId: string) {
  const { rows } = await tx.query<{ activo: boolean; rol_id: number | null }>(
    `select activo, rol_id from "user" where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El usuario no existe");
  const activo = cambios.activo ?? actual.activo;
  const rolId = cambios.rolId ?? actual.rol_id;
  if (cambios.rolId !== undefined) {
    const rol = await tx.query(`select 1 from rol where id = $1`, [cambios.rolId]);
    if (!rol.rowCount) throw new ErrorDeNegocio(422, "El rol no existe");
  }

  await tx.query(`update "user" set activo = $2, rol_id = $3, "updatedAt" = now() where id = $1`, [id, activo, rolId]);
  await asegurarAdministradorActivo(tx);
  // Desactivar cierra sus sesiones abiertas de inmediato.
  if (!activo) await tx.query(`delete from session where "userId" = $1`, [id]);

  if (activo !== actual.activo)
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "usuario",
      registroId: id,
      operacion: activo ? "activar" : "desactivar",
      anterior: { activo: actual.activo },
      nuevo: { activo },
    });
  if (rolId !== actual.rol_id)
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "usuario",
      registroId: id,
      operacion: "cambiar_rol",
      anterior: { rolId: actual.rol_id },
      nuevo: { rolId },
    });
}

/**
 * RF-53: siempre queda al menos un administrador activo (un usuario activo cuyo rol tiene `seguridad:editar`).
 * Se verifica después del cambio y en su misma transacción; `for update` bloquea a los administradores para que
 * dos cambios simultáneos no dejen el sistema sin ninguno.
 */
async function asegurarAdministradorActivo(tx: Tx) {
  const { rowCount } = await tx.query(
    `select u.id from "user" u
       join permiso p on p.rol_id = u.rol_id and p.modulo = 'seguridad' and p.accion = 'editar'
      where u.activo
        for update of u`,
  );
  if (!rowCount) throw new ErrorDeNegocio(409, "Debe quedar al menos un administrador activo");
}
