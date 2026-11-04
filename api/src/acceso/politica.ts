// Componente `acceso`: la política del usuario (RF-52, RF-57, RNF-08). Una sola ida a la BD por request.
// Lleva lo que el rol puede hacer y lo que no ve (campos de la ficha, fotos y documentos); cada componente la aplica en
// su propio SQL.
import type { Permiso } from "@matp/esquemas";
import { pool } from "../compartido/db";
import type { Principal } from "../http/tipos";

/** Devuelve null si el usuario no existe o está desactivado. */
export async function cargarPolitica(usuarioId: string): Promise<Principal | null> {
  const { rows } = await pool.query<{
    nombre: string;
    usuario: string;
    rol: string | null;
    permisos: Permiso[];
    ocultos: string[];
  }>(
    `select u.name as nombre, u.username as usuario, r.nombre as rol,
            array(select p.modulo || ':' || p.accion from permiso p where p.rol_id = u.rol_id) as permisos,
            array(select v.clave from visibilidad_rol v where v.rol_id = u.rol_id) as ocultos
       from "user" u
       left join rol r on r.id = u.rol_id
      where u.id = $1 and u.activo`,
    [usuarioId],
  );
  const fila = rows[0];
  if (!fila) return null;
  return {
    usuarioId,
    nombre: fila.nombre,
    usuario: fila.usuario,
    rol: fila.rol,
    permisos: new Set(fila.permisos),
    ocultos: new Set(fila.ocultos),
  };
}
