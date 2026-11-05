// Componente `piezas`: escrituras sobre la ficha (RF-01, RF-02, RF-06 a RF-09, RF-12 a RF-14), su estado y ubicación
// con historial (RF-22, RF-23, RF-25, RF-26) y la curación (RF-40). Los identificadores están en `identificadores.ts`
// y los catálogos de colecciones y ubicaciones, en `catalogos.ts`.
//
// Cada escritura recibe un `Tx`, valida contra la BD dentro de la transacción, escribe y llama a `registrarAuditoria`
// en la misma transacción, con el valor anterior y el nuevo (D-17).
import type { Baja, EstadoCambio, PiezaCambios, PiezaNueva, RevisionCambio } from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria } from "../auditoria/registrar";
import type { Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { bloquear, bloquearActiva, marcarModificada } from "./bloqueo";
import {
  type Campo,
  type Detalle,
  guardarTerminos,
  leerCampos,
  leerTerminosAsignados,
  SIN_VALORES,
  validarValores,
} from "./campos";
import { insertarIdentificador } from "./identificadores";

/** Una referencia de la ficha (colección, régimen, ubicación) que tiene que existir y estar activa. */
async function validarActivo(
  tx: Tx,
  tabla: "coleccion" | "regimen_tenencia" | "ubicacion",
  id: number,
  campo: string,
  detalles: Detalle[],
) {
  const textos = {
    coleccion: ["La colección no existe", "La colección está inactiva: elige otra"],
    regimen_tenencia: ["El régimen de tenencia no existe", "El régimen de tenencia está inactivo: elige otro"],
    ubicacion: ["La ubicación no existe", "La ubicación está inactiva: elige otra"],
  } as const;
  const { rows } = await tx.query<{ activo: boolean; regimen_id?: number | null }>(
    `select activo${tabla === "coleccion" ? ", regimen_id::int" : ""} from ${tabla} where id = $1`,
    [id],
  );
  if (!rows[0]) detalles.push({ campo, mensaje: textos[tabla][0] });
  else if (!rows[0].activo) detalles.push({ campo, mensaje: textos[tabla][1] });
  return rows[0];
}

/** El estado sale del diccionario asociado al campo «estado» (RF-22): por omisión, exhibido, almacenado o en mantenimiento. */
async function validarEstado(tx: Tx, campos: Map<string, Campo>, estadoId: number) {
  const { rows } = await tx.query<{ etiqueta: string; activo: boolean }>(
    `select etiqueta, activo from valor_diccionario where id = $1 and diccionario_id = $2`,
    [estadoId, campos.get("estado")?.diccionarioId ?? null],
  );
  if (!rows[0]) throw new ErrorDeNegocio(422, "Elige un estado de la lista configurada");
  if (!rows[0].activo) throw new ErrorDeNegocio(422, `El estado «${rows[0].etiqueta}» está inactivo: elige otro`);
  return rows[0].etiqueta;
}

/** Un campo obligatorio y activo que queda vacío (RF-12). La etiqueta sale del catálogo, como la ve el usuario. */
function exigir(campos: Map<string, Campo>, clave: string, campo: string, detalles: Detalle[]) {
  const c = campos.get(clave);
  if (c?.activo && c.obligatorio && !detalles.some((d) => d.campo === campo))
    detalles.push({ campo, mensaje: `«${c.etiqueta}» es obligatorio: complétalo para guardar` });
}

function rechazarSiHayErrores(detalles: Detalle[]) {
  if (!detalles.length) return;
  throw new ErrorDeNegocio(
    422,
    detalles.length === 1 ? detalles[0]!.mensaje : `No se guardó la ficha: revisa ${detalles.length} campos`,
    detalles,
  );
}

/** Quita las claves vacías: en pieza.valores solo se guarda lo que tiene valor. */
const sinVacios = (valores: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== null));

export interface OpcionesEscritura {
  /** Lo que el rol de quien registra no ve (RF-57). No se le exige: la pieza queda incompleta (RF-27). */
  ocultos?: ReadonlySet<string>;
  /**
   * La escritura la hace una importación (RF-36): no exige los obligatorios (la fila incompleta se carga como
   * pendiente, RF-34), la pieza nueva queda pendiente de curación (RF-40) y la auditoría lleva el lote.
   */
  loteId?: string;
}

export async function crearPieza(
  tx: Tx,
  datos: z.infer<typeof PiezaNueva>,
  autorId: string,
  { ocultos = new Set(), loteId }: OpcionesEscritura = {},
): Promise<number> {
  const campos = await leerCampos(tx);
  const detalles: Detalle[] = [];
  const { valores, terminos } = await validarValores(tx, campos, datos.valores, SIN_VALORES, detalles);

  // Sin régimen indicado, la pieza recibe el de su colección (RF-09).
  let regimenId = datos.regimenId;
  if (datos.coleccionId !== null) {
    const coleccion = await validarActivo(tx, "coleccion", datos.coleccionId, "coleccionId", detalles);
    if (regimenId === undefined) regimenId = coleccion?.regimen_id ?? null;
  }
  regimenId ??= null;
  if (regimenId !== null) await validarActivo(tx, "regimen_tenencia", regimenId, "regimenId", detalles);
  if (datos.ubicacionId !== null) await validarActivo(tx, "ubicacion", datos.ubicacionId, "ubicacionId", detalles);

  // Obligatoriedad (RF-12): al crear, todos los campos obligatorios y activos.
  const tieneSistema: Record<string, [boolean, string]> = {
    identificadores: [datos.identificadores.length > 0, "identificadores"],
    coleccion: [datos.coleccionId !== null, "coleccionId"],
    regimen_tenencia: [regimenId !== null, "regimenId"],
    estado: [datos.estadoId !== null, "estadoId"],
    ubicacion: [datos.ubicacionId !== null, "ubicacionId"],
  };
  for (const c of campos.values()) {
    if (c.clave === "denominacion" || ocultos.has(c.clave) || loteId) continue;
    if (c.tipo === "sistema") {
      const [tiene, campo] = tieneSistema[c.clave] ?? [true, c.clave];
      if (!tiene) exigir(campos, c.clave, campo, detalles);
    } else if (c.tipo === "termino" ? !terminos.get(c.id)?.length : (valores[c.clave] ?? null) === null)
      exigir(campos, c.clave, `valores.${c.clave}`, detalles);
  }
  rechazarSiHayErrores(detalles);
  const estado = datos.estadoId === null ? null : await validarEstado(tx, campos, datos.estadoId);

  const guardados = sinVacios(valores);
  const { rows } = await tx.query<{ id: number }>(
    `insert into pieza (denominacion, valores, coleccion_id, regimen_id, condiciones_uso, estado_id, ubicacion_id,
                        creado_por, modificado_por, revision)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9) returning id::int`,
    [
      datos.denominacion,
      guardados,
      datos.coleccionId,
      regimenId,
      datos.condicionesUso || null,
      datos.estadoId,
      datos.ubicacionId,
      autorId,
      loteId ? "pendiente" : null,
    ],
  );
  const id = rows[0]!.id;

  const identificadores = [];
  for (const [i, identificador] of datos.identificadores.entries()) {
    try {
      identificadores.push({
        tipoId: identificador.tipoId,
        ...(await insertarIdentificador(tx, id, regimenId, identificador, loteId ?? null)),
      });
    } catch (e) {
      if (e instanceof ErrorDeNegocio)
        throw new ErrorDeNegocio(e.status, e.message, [{ campo: `identificadores.${i}.valor`, mensaje: e.message }]);
      throw e;
    }
  }
  await guardarTerminos(tx, id, terminos, autorId);
  if (datos.estadoId !== null)
    await tx.query(
      `insert into historial_estado (pieza_id, nuevo_id, motivo, usuario_id) values ($1, $2, 'Registro de la pieza', $3)`,
      [id, datos.estadoId, autorId],
    );
  if (datos.ubicacionId !== null)
    await tx.query(`insert into historial_ubicacion (pieza_id, nuevo_id, usuario_id) values ($1, $2, $3)`, [
      id,
      datos.ubicacionId,
      autorId,
    ]);

  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "crear",
    loteId,
    nuevo: {
      denominacion: datos.denominacion,
      valores: guardados,
      terminos: Object.fromEntries(terminos),
      identificadores,
      coleccionId: datos.coleccionId,
      regimenId,
      condicionesUso: datos.condicionesUso || null,
      estado,
      ubicacionId: datos.ubicacionId,
    },
  });
  return id;
}

export async function cambiarPieza(
  tx: Tx,
  id: number,
  cambios: z.infer<typeof PiezaCambios>,
  autorId: string,
  { loteId }: Pick<OpcionesEscritura, "loteId"> = {},
) {
  // Sin control de concurrencia: gana el último que guarda y la auditoría conserva los dos cambios (guía, §4).
  const actual = await bloquearActiva(tx, id);

  const campos = await leerCampos(tx);
  const detalles: Detalle[] = [];
  const terminosActuales = await leerTerminosAsignados(tx, id);
  const { valores, terminos, vacios } = await validarValores(
    tx,
    campos,
    cambios.valores ?? {},
    { valores: actual.valores, terminos: terminosActuales },
    detalles,
  );
  // Al editar, un campo obligatorio no puede quedar vacío, pero los que ya faltaban no impiden guardar: la pieza
  // sigue marcada como incompleta (RF-27). Así una pieza importada se corrige de a pocos.
  for (const clave of vacios) exigir(campos, clave, `valores.${clave}`, detalles);

  const sistema = diferencias(
    {
      denominacion: actual.denominacion,
      coleccionId: actual.coleccionId,
      regimenId: actual.regimenId,
      condicionesUso: actual.condicionesUso,
      ubicacionId: actual.ubicacionId,
    },
    {
      denominacion: cambios.denominacion,
      coleccionId: cambios.coleccionId,
      regimenId: cambios.regimenId,
      condicionesUso: cambios.condicionesUso === undefined ? undefined : cambios.condicionesUso || null,
      ubicacionId: cambios.ubicacionId,
    },
  );
  const nuevo = sistema.nuevo as Partial<Record<"coleccionId" | "regimenId" | "ubicacionId", number | null>>;
  if (nuevo.coleccionId === null) exigir(campos, "coleccion", "coleccionId", detalles);
  else if (nuevo.coleccionId !== undefined)
    await validarActivo(tx, "coleccion", nuevo.coleccionId, "coleccionId", detalles);
  if (nuevo.regimenId === null) exigir(campos, "regimen_tenencia", "regimenId", detalles);
  else if (nuevo.regimenId !== undefined) {
    await validarActivo(tx, "regimen_tenencia", nuevo.regimenId, "regimenId", detalles);
    await validarRegimenConIdentificadores(tx, id, nuevo.regimenId, detalles);
  }
  if (nuevo.ubicacionId) await validarActivo(tx, "ubicacion", nuevo.ubicacionId, "ubicacionId", detalles);
  rechazarSiHayErrores(detalles);

  const quitar = Object.keys(valores).filter((k) => valores[k] === null);
  const poner = sinVacios(valores);
  if (!sistema.cambio && !quitar.length && !Object.keys(poner).length && !terminos.size) return; // nada cambió

  const columnas: Record<string, string> = {
    denominacion: "denominacion",
    coleccionId: "coleccion_id",
    regimenId: "regimen_id",
    condicionesUso: "condiciones_uso",
    ubicacionId: "ubicacion_id",
  };
  const params: unknown[] = [id, autorId, poner, quitar];
  const sets = Object.entries(sistema.nuevo).map(([k, v]) => {
    params.push(v);
    return `${columnas[k]} = $${params.length}`;
  });
  await tx.query(
    `update pieza
        set ${[...sets, "valores = (valores || $3::jsonb) - $4::text[]"].join(", ")},
            modificado_por = $2, modificado_en = now()
      where id = $1`,
    params,
  );
  await guardarTerminos(tx, id, terminos, autorId);
  // El cambio de ubicación se registra solo, sin formulario de traslado (RF-26).
  if (nuevo.ubicacionId)
    await tx.query(
      `insert into historial_ubicacion (pieza_id, anterior_id, nuevo_id, usuario_id) values ($1, $2, $3, $4)`,
      [id, actual.ubicacionId, nuevo.ubicacionId, autorId],
    );

  const anteriorValores = Object.fromEntries(Object.keys(valores).map((k) => [k, actual.valores[k] ?? null]));
  const anteriorTerminos = Object.fromEntries([...terminos.keys()].map((c) => [c, terminosActuales.get(c) ?? []]));
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "editar",
    loteId,
    anterior: { ...sistema.anterior, valores: anteriorValores, terminos: anteriorTerminos },
    nuevo: { ...sistema.nuevo, valores, terminos: Object.fromEntries(terminos) },
  });
}

/** Un régimen nuevo tiene que admitir los identificadores que la pieza ya tiene (RF-04, RF-09). */
async function validarRegimenConIdentificadores(tx: Tx, piezaId: number, regimenId: number, detalles: Detalle[]) {
  const { rows } = await tx.query<{ tipo: string; valor: string }>(
    `select t.nombre as tipo, i.valor_original as valor
       from identificador i join tipo_identificador t on t.id = i.tipo_id
      where i.pieza_id = $1
        and not exists (select 1 from tipo_identificador_regimen r where r.tipo_id = i.tipo_id and r.regimen_id = $2)
      order by t.orden, i.id`,
    [piezaId, regimenId],
  );
  if (rows.length)
    detalles.push({
      campo: "regimenId",
      mensaje: `El régimen elegido no admite ${rows.map((r) => `«${r.tipo}» ${r.valor}`).join(", ")}: revisa los identificadores antes de cambiarlo`,
    });
}

/** Cambio de estado con motivo obligatorio e historial (RF-22, RF-23). No toca la ubicación ni la conservación. */
export async function cambiarEstado(
  tx: Tx,
  id: number,
  { estadoId, motivo }: z.infer<typeof EstadoCambio>,
  autorId: string,
) {
  const actual = await bloquearActiva(tx, id);
  if (actual.estadoId === estadoId) throw new ErrorDeNegocio(409, "La pieza ya tiene ese estado: elige uno distinto");
  const campos = await leerCampos(tx);
  const nuevo = await validarEstado(tx, campos, estadoId);
  const { rows } = await tx.query<{ etiqueta: string }>(`select etiqueta from valor_diccionario where id = $1`, [
    actual.estadoId,
  ]);
  await tx.query(`update pieza set estado_id = $2 where id = $1`, [id, estadoId]);
  await marcarModificada(tx, id, autorId);
  await tx.query(
    `insert into historial_estado (pieza_id, anterior_id, nuevo_id, motivo, usuario_id) values ($1, $2, $3, $4, $5)`,
    [id, actual.estadoId, estadoId, motivo, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "editar",
    anterior: { estado: rows[0]?.etiqueta ?? null },
    nuevo: { estado: nuevo },
    motivo,
  });
}

/**
 * Curación (RF-40): pendiente → en revisión → validado, o de vuelta. Solo las piezas que entraron como pendientes
 * (las de la importación) pasan por curación. Validar exige que la ficha esté completa y guarda quién y cuándo.
 */
export async function cambiarRevision(
  tx: Tx,
  id: number,
  { revision }: z.infer<typeof RevisionCambio>,
  autorId: string,
) {
  const actual = await bloquearActiva(tx, id);
  if (actual.revision === null) throw new ErrorDeNegocio(409, "La pieza no está en curación");
  if (actual.revision === revision) throw new ErrorDeNegocio(409, "La pieza ya está en ese estado de revisión");
  if (revision === "validado") {
    const { rows } = await tx.query<{ etiqueta: string }>(
      `select etiqueta from pieza_faltante where pieza_id = $1 order by orden`,
      [id],
    );
    if (rows.length)
      throw new ErrorDeNegocio(
        422,
        `No se puede validar: faltan ${rows.map((r) => `«${r.etiqueta}»`).join(", ")}. Completa la ficha primero`,
      );
  }
  const validado = revision === "validado";
  await tx.query(
    `update pieza set revision = $2, validado_por = $3, validado_en = case when $4 then now() end where id = $1`,
    [id, revision, validado ? autorId : null, validado],
  );
  await marcarModificada(tx, id, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "editar",
    anterior: { revision: actual.revision },
    nuevo: { revision },
  });
}

/** Baja lógica (RF-13): la pieza no se borra; deja de salir en las búsquedas y conserva su historial. */
export async function darDeBaja(tx: Tx, id: number, { motivo }: z.infer<typeof Baja>, autorId: string) {
  await bloquearActiva(tx, id);
  const { rows } = await tx.query<{ baja_en: Date }>(
    `update pieza set baja_en = now(), baja_motivo = $2, modificado_por = $3, modificado_en = now()
      where id = $1 returning baja_en`,
    [id, motivo, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "baja",
    anterior: { bajaEn: null },
    nuevo: { bajaEn: rows[0]!.baja_en },
    motivo,
  });
}

export async function restaurar(tx: Tx, id: number, autorId: string) {
  const actual = await bloquear(tx, id);
  if (!actual.bajaEn) throw new ErrorDeNegocio(409, "La pieza no está dada de baja");
  await tx.query(
    `update pieza set baja_en = null, baja_motivo = null, modificado_por = $2, modificado_en = now() where id = $1`,
    [id, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "restaurar",
    anterior: { bajaEn: actual.bajaEn, bajaMotivo: actual.bajaMotivo },
    nuevo: { bajaEn: null },
  });
}
