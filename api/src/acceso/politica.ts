// Componente `acceso`: la política del usuario (RF-52, RNF-08). Una sola ida a la BD por request.
// PROTOTIPO DE ARQUITECTURA: falta la visibilidad de campos por rol (RF-57), que también se arma aquí y
// cubre los campos de la ficha, las fotografías y los documentos (docs/desarrollo/guia-implementacion.md).
import type { Permiso } from "@matp/esquemas";
import { pool } from "../compartido/db";
import type { Principal } from "../http/tipos";

/** Devuelve null si el usuario no existe o está desactivado. */
export async function cargarPolitica(usuarioId: string): Promise<Principal | null> {
  const { rows } = await pool.query<{ nombre: string; usuario: string; rol: string | null; permisos: Permiso[] }>(
    `select u.name as nombre, u.username as usuario, r.nombre as rol,
            array(select p.modulo || ':' || p.accion from permiso p where p.rol_id = u.rol_id) as permisos
       from "user" u
       left join rol r on r.id = u.rol_id
      where u.id = $1 and u.activo`,
    [usuarioId],
  );
  const fila = rows[0];
  if (!fila) return null;
  return { usuarioId, nombre: fila.nombre, usuario: fila.usuario, rol: fila.rol, permisos: new Set(fila.permisos) };
}
