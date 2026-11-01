// Componente `piezas`: los catálogos jerárquicos de colecciones y subcolecciones (RF-07, RF-09) y de ubicaciones
// (RF-24). Nada se elimina: lo inactivo no se ofrece en las fichas nuevas, y las piezas que ya lo usan lo conservan.
import type { ColeccionDatos, UbicacionDatos } from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria } from "../auditoria/registrar";
import { cerrariaCiclo } from "../compartido/arbol";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";

type Tabla = "coleccion" | "ubicacion";

const TEXTOS = {
  coleccion: {
    noExiste: "La colección no existe",
    padre: "La colección padre no existe",
    ciclo: "Relación circular: la colección padre es la misma colección o una de sus subcolecciones",
    repetida: (n: string) => `Ya existe la colección «${n}» en ese nivel`,
  },
  ubicacion: {
    noExiste: "La ubicación no existe",
    padre: "La ubicación superior no existe",
    ciclo: "Relación circular: la ubicación superior es la misma ubicación o una que está dentro de ella",
    repetida: (n: string) => `Ya existe la ubicación «${n}» en ese nivel`,
  },
} as const;

async function validarPadre(tx: Tx, tabla: Tabla, padreId: number | null, id?: number) {
  if (padreId === null) return;
  const { rowCount } = await tx.query(`select 1 from ${tabla} where id = $1`, [padreId]);
  if (!rowCount) throw new ErrorDeNegocio(422, TEXTOS[tabla].padre);
  if (id !== undefined && (await cerrariaCiclo(tx, tabla, id, padreId)))
    throw new ErrorDeNegocio(422, TEXTOS[tabla].ciclo);
}

async function validarRegimen(tx: Tx, regimenId: number | null) {
  if (regimenId === null) return;
  const { rows } = await tx.query<{ activo: boolean }>(`select activo from regimen_tenencia where id = $1`, [
    regimenId,
  ]);
  if (!rows[0]) throw new ErrorDeNegocio(422, "El régimen de tenencia no existe");
  if (!rows[0].activo) throw new ErrorDeNegocio(422, "El régimen de tenencia está inactivo");
}

/** Inserta o actualiza y traduce el nombre repetido en el mismo nivel a un 409. */
async function guardar<T>(tabla: Tabla, nombre: string, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, TEXTOS[tabla].repetida(nombre));
    throw e;
  }
}

export async function cambiarActivo(tx: Tx, tabla: Tabla, id: number, activo: boolean, autorId: string) {
  const { rows } = await tx.query<{ activo: boolean }>(`select activo from ${tabla} where id = $1 for update`, [id]);
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, TEXTOS[tabla].noExiste);
  if (actual.activo === activo) return;
  await tx.query(`update ${tabla} set activo = $2 where id = $1`, [id, activo]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: tabla,
    registroId: id,
    operacion: activo ? "activar" : "desactivar",
    anterior: { activo: actual.activo },
    nuevo: { activo },
  });
}

// ---------------------------------------------------------------- colecciones (RF-07, RF-09)

const coleccionGuardada = (d: z.infer<typeof ColeccionDatos>) => ({
  nombre: d.nombre,
  padreId: d.padreId,
  descripcion: d.descripcion || null,
  regimenId: d.regimenId,
  condicionesUso: d.condicionesUso || null,
});

export async function crearColeccion(tx: Tx, datos: z.infer<typeof ColeccionDatos>, autorId: string) {
  const c = coleccionGuardada(datos);
  await validarPadre(tx, "coleccion", c.padreId);
  await validarRegimen(tx, c.regimenId);
  const id = await guardar("coleccion", c.nombre, async () => {
    const { rows } = await tx.query<{ id: number }>(
      `insert into coleccion (nombre, padre_id, descripcion, regimen_id, condiciones_uso)
       values ($1, $2, $3, $4, $5) returning id`,
      [c.nombre, c.padreId, c.descripcion, c.regimenId, c.condicionesUso],
    );
    return rows[0]!.id;
  });
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "coleccion",
    registroId: id,
    operacion: "crear",
    nuevo: c,
  });
  return id;
}

export async function cambiarColeccion(tx: Tx, id: number, datos: z.infer<typeof ColeccionDatos>, autorId: string) {
  const { rows } = await tx.query<ReturnType<typeof coleccionGuardada>>(
    `select nombre, padre_id::int as "padreId", descripcion, regimen_id::int as "regimenId",
            condiciones_uso as "condicionesUso"
       from coleccion where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, TEXTOS.coleccion.noExiste);
  const c = coleccionGuardada(datos);
  const d = diferencias(actual, c);
  if (!d.cambio) return;
  if (c.padreId !== actual.padreId) await validarPadre(tx, "coleccion", c.padreId, id);
  if (c.regimenId !== actual.regimenId) await validarRegimen(tx, c.regimenId);
  await guardar("coleccion", c.nombre, () =>
    tx.query(
      `update coleccion set nombre = $2, padre_id = $3, descripcion = $4, regimen_id = $5, condiciones_uso = $6
        where id = $1`,
      [id, c.nombre, c.padreId, c.descripcion, c.regimenId, c.condicionesUso],
    ),
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "coleccion",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

// ---------------------------------------------------------------- ubicaciones (RF-24)

export async function crearUbicacion(tx: Tx, datos: z.infer<typeof UbicacionDatos>, autorId: string) {
  await validarPadre(tx, "ubicacion", datos.padreId);
  const id = await guardar("ubicacion", datos.nombre, async () => {
    const { rows } = await tx.query<{ id: number }>(
      `insert into ubicacion (nombre, padre_id, nivel, orden) values ($1, $2, $3, $4) returning id`,
      [datos.nombre, datos.padreId, datos.nivel, datos.orden],
    );
    return rows[0]!.id;
  });
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "ubicacion",
    registroId: id,
    operacion: "crear",
    nuevo: datos,
  });
  return id;
}

export async function cambiarUbicacion(tx: Tx, id: number, datos: z.infer<typeof UbicacionDatos>, autorId: string) {
  const { rows } = await tx.query<z.infer<typeof UbicacionDatos>>(
    `select nombre, padre_id::int as "padreId", nivel, orden from ubicacion where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, TEXTOS.ubicacion.noExiste);
  const d = diferencias(actual, datos);
  if (!d.cambio) return;
  if (datos.padreId !== actual.padreId) await validarPadre(tx, "ubicacion", datos.padreId, id);
  await guardar("ubicacion", datos.nombre, () =>
    tx.query(`update ubicacion set nombre = $2, padre_id = $3, nivel = $4, orden = $5 where id = $1`, [
      id,
      datos.nombre,
      datos.padreId,
      datos.nivel,
      datos.orden,
    ]),
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "ubicacion",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}
