// Componente `acceso`: roles con sus permisos por acción (RF-52) y la visibilidad de campos por rol (RF-57).
// Los roles precargados son un borrador (P-04): se editan como cualquier otro. No se borran: un rol sin usuarios
// simplemente no se asigna. Nada se precarga en la visibilidad (P-05): por omisión, cada rol ve todo.
import { OCULTABLES_ADJUNTOS, type RolDatos, type RolDetalle } from "@matp/esquemas";
import type { z } from "zod";
import { esViolacionDeUnicidad, pool, type Tx } from "../compartido/db";
import { registrarAuditoria } from "../auditoria/registrar";
import { ErrorDeNegocio } from "../http/errores";
import { asegurarAdministradorActivo } from "./usuarios";

type Datos = z.infer<typeof RolDatos>;

export async function listarRoles() {
  const { rows } = await pool.query<z.infer<typeof RolDetalle>>(
    `select r.id::int, r.nombre, r.descripcion, r.precargado,
            array(select p.modulo || ':' || p.accion from permiso p where p.rol_id = r.id
                   order by p.modulo, p.accion) as permisos,
            array(select v.clave from visibilidad_rol v where v.rol_id = r.id order by v.clave) as ocultos,
            (select count(*)::int from "user" u where u.rol_id = r.id) as usuarios
       from rol r
      order by r.id`,
  );
  return rows;
}

export async function crearRol(tx: Tx, datos: Datos, autorId: string) {
  let id: number;
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into rol (nombre, descripcion) values ($1, $2) returning id::int`,
      [datos.nombre, datos.descripcion],
    );
    id = rows[0]!.id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe un rol «${datos.nombre}»`);
    throw e;
  }
  const permisos = [...new Set(datos.permisos)].sort();
  await guardarPermisos(tx, id, permisos);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "rol",
    registroId: id,
    operacion: "crear",
    nuevo: { nombre: datos.nombre, descripcion: datos.descripcion, permisos },
  });
  return id;
}

/** Cambia el nombre, la descripción y los permisos. Nunca deja el sistema sin un administrador activo (RF-53). */
export async function editarRol(tx: Tx, id: number, datos: Datos, autorId: string) {
  const { rows } = await tx.query<{ nombre: string; descripcion: string | null; permisos: string[] }>(
    `select nombre, descripcion,
            array(select p.modulo || ':' || p.accion from permiso p where p.rol_id = r.id) as permisos
       from rol r where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El rol no existe");
  const permisos: string[] = [...new Set(datos.permisos)].sort();
  const agregados = permisos.filter((p) => !actual.permisos.includes(p));
  const quitados = actual.permisos.filter((p) => !permisos.includes(p)).sort();

  try {
    await tx.query(`update rol set nombre = $2, descripcion = $3 where id = $1`, [id, datos.nombre, datos.descripcion]);
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe un rol «${datos.nombre}»`);
    throw e;
  }
  if (agregados.length || quitados.length) {
    await tx.query(`delete from permiso where rol_id = $1`, [id]);
    await guardarPermisos(tx, id, permisos);
    await asegurarAdministradorActivo(tx);
  }

  const anterior: Record<string, unknown> = {};
  const nuevo: Record<string, unknown> = {};
  if (datos.nombre !== actual.nombre) [anterior.nombre, nuevo.nombre] = [actual.nombre, datos.nombre];
  if (datos.descripcion !== actual.descripcion)
    [anterior.descripcion, nuevo.descripcion] = [actual.descripcion, datos.descripcion];
  // Los permisos se auditan como lo que se quitó y lo que se agregó: así se lee el cambio sin comparar listas.
  if (quitados.length) anterior.permisos = quitados;
  if (agregados.length) nuevo.permisos = agregados;
  if (Object.keys(anterior).length || Object.keys(nuevo).length)
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "rol",
      registroId: id,
      operacion: "editar",
      anterior,
      nuevo,
    });
}

/** Reemplaza lo que el rol no ve (RF-57). La denominación no se oculta: sin ella no hay listado ni ficha. */
export async function fijarVisibilidad(tx: Tx, id: number, ocultos: string[], autorId: string) {
  const { rows } = await tx.query<{ ocultos: string[] }>(
    `select array(select v.clave from visibilidad_rol v where v.rol_id = r.id order by v.clave) as ocultos
       from rol r where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El rol no existe");

  const pedidos = [...new Set(ocultos)].sort();
  const { rows: campos } = await tx.query<{ clave: string }>(`select clave from campo_ficha where clave = any($1)`, [
    pedidos,
  ]);
  const validas = new Set<string>([...campos.map((c) => c.clave), ...OCULTABLES_ADJUNTOS]);
  const detalles = pedidos.flatMap((clave) =>
    clave === "denominacion"
      ? [{ campo: "ocultos", mensaje: "La denominación no se puede ocultar" }]
      : validas.has(clave)
        ? []
        : [{ campo: "ocultos", mensaje: `El campo «${clave}» no existe en el catálogo de la ficha` }],
  );
  if (detalles.length) throw new ErrorDeNegocio(400, "Revisa los campos ocultos", detalles);
  if (JSON.stringify(pedidos) === JSON.stringify(actual.ocultos)) return;

  await tx.query(`delete from visibilidad_rol where rol_id = $1`, [id]);
  await tx.query(`insert into visibilidad_rol (rol_id, clave) select $1, unnest($2::text[])`, [id, pedidos]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "rol",
    registroId: id,
    operacion: "editar",
    anterior: { ocultos: actual.ocultos },
    nuevo: { ocultos: pedidos },
  });
}

async function guardarPermisos(tx: Tx, rolId: number, permisos: string[]) {
  if (!permisos.length) return;
  await tx.query(
    `insert into permiso (rol_id, modulo, accion)
     select $1, split_part(p, ':', 1), split_part(p, ':', 2) from unnest($2::text[]) p`,
    [rolId, permisos],
  );
}
