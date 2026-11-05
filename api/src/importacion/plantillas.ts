// Componente `importacion`: plantillas de mapeo reutilizables (RF-29). La precargada («Inventario MATP») sale del
// perfil público del lab y se edita como cualquier otra.
import type { Plantilla, PlantillaDatos } from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria } from "../auditoria/registrar";
import { esViolacionDeUnicidad, pool, type Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";

type Datos = z.infer<typeof PlantillaDatos>;

export async function listarPlantillas() {
  const { rows } = await pool.query<z.infer<typeof Plantilla>>(
    `select id::int, nombre, descripcion, columnas, precargada, activo from plantilla_mapeo order by precargada desc, nombre`,
  );
  return rows;
}

/** Cada destino tiene que existir: un campo del catálogo o un tipo de identificador. */
async function validarColumnas(tx: Tx, datos: Datos) {
  const claves = datos.columnas.flatMap((c) => (c.destino && "campo" in c.destino ? [c.destino.campo] : []));
  const tipos = datos.columnas.flatMap((c) =>
    c.destino && "identificador" in c.destino ? [c.destino.identificador] : [],
  );
  const [campos, ids] = await Promise.all([
    tx.query<{ clave: string }>(`select clave from campo_ficha where clave = any($1::text[])`, [claves]),
    tx.query<{ id: number }>(`select id::int from tipo_identificador where id = any($1::bigint[])`, [tipos]),
  ]);
  const hay = { campos: new Set(campos.rows.map((r) => r.clave)), tipos: new Set(ids.rows.map((r) => r.id)) };
  const detalles = datos.columnas.flatMap((c, i) => {
    if (!c.destino) return [];
    if ("campo" in c.destino && !hay.campos.has(c.destino.campo))
      return [{ campo: `columnas.${i}.destino`, mensaje: `El campo «${c.destino.campo}» no existe` }];
    if ("identificador" in c.destino && !hay.tipos.has(c.destino.identificador))
      return [{ campo: `columnas.${i}.destino`, mensaje: "El tipo de identificador no existe" }];
    return [];
  });
  if (detalles.length) throw new ErrorDeNegocio(400, "Revisa los destinos de las columnas", detalles);
}

const yaExiste = (e: unknown, nombre: string) =>
  esViolacionDeUnicidad(e) ? new ErrorDeNegocio(409, `Ya existe una plantilla «${nombre}»`) : e;

export async function crearPlantilla(tx: Tx, datos: Datos, autorId: string) {
  await validarColumnas(tx, datos);
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into plantilla_mapeo (nombre, descripcion, columnas) values ($1, $2, $3) returning id::int`,
      [datos.nombre, datos.descripcion, JSON.stringify(datos.columnas)],
    );
    const id = rows[0]!.id;
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "plantilla_mapeo",
      registroId: id,
      operacion: "crear",
      nuevo: datos,
    });
    return id;
  } catch (e) {
    throw yaExiste(e, datos.nombre);
  }
}

export async function editarPlantilla(tx: Tx, id: number, datos: Datos & { activo?: boolean }, autorId: string) {
  const { rows } = await tx.query<Datos & { activo: boolean }>(
    `select nombre, descripcion, columnas, activo from plantilla_mapeo where id = $1 for update`,
    [id],
  );
  if (!rows[0]) throw new ErrorDeNegocio(404, "La plantilla no existe");
  await validarColumnas(tx, datos);
  const d = diferencias(rows[0], { ...datos, activo: datos.activo ?? rows[0].activo });
  if (!d.cambio) return;
  try {
    await tx.query(
      `update plantilla_mapeo set nombre = $2, descripcion = $3, columnas = $4, activo = $5 where id = $1`,
      [id, datos.nombre, datos.descripcion, JSON.stringify(datos.columnas), datos.activo ?? rows[0].activo],
    );
  } catch (e) {
    throw yaExiste(e, datos.nombre);
  }
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "plantilla_mapeo",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}
