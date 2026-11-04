// Componente `configuracion`: escrituras sobre el catálogo de campos (RF-54), los tipos de identificador (RF-55), los
// regímenes de tenencia (RF-56), las reglas de importación (RF-58) y los datos de la institución (RF-59).
// Cada escritura recibe un `Tx`, valida contra la BD dentro de la transacción y audita lo que cambió (D-17).
import type {
  CampoCambios,
  CampoNuevo,
  Institucion,
  RegimenTenenciaDatos,
  ReglasImportacion,
  TipoIdentificadorDatos,
} from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria } from "../auditoria/registrar";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { claveTecnica } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";

// Los ids de los arreglos se leen con `::int`: db.ts convierte bigint a number, pero no bigint[], que llegaría como
// texto y haría que `diferencias` viera un cambio que no existe.
const ordenados = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b);

// ---------------------------------------------------------------- catálogo de campos (RF-54)

export async function crearCampo(tx: Tx, datos: z.infer<typeof CampoNuevo>, autorId: string) {
  const clave = claveTecnica(datos.etiqueta);
  const { rows: repetidos } = await tx.query(
    `select 1 from campo_ficha where clave = $1 or lower(public.matp_unaccent(etiqueta)) = lower(public.matp_unaccent($2))`,
    [clave, datos.etiqueta],
  );
  if (repetidos.length) throw new ErrorDeNegocio(409, `Ya existe un campo «${datos.etiqueta}»`);
  await validarVocabulario(tx, datos.tesauroId, datos.diccionarioId);
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into campo_ficha (clave, etiqueta, tipo, grupo, obligatorio, tesauro_id, diccionario_id, orden)
       values ($1, $2, $3, $4, $5, $6, $7, (select coalesce(max(orden), 0) + 10 from campo_ficha))
       returning id`,
      [clave, datos.etiqueta, datos.tipo, datos.grupo, datos.obligatorio, datos.tesauroId, datos.diccionarioId],
    );
    const id = rows[0]!.id;
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "campo_ficha",
      registroId: id,
      operacion: "crear",
      nuevo: { clave, ...datos },
    });
    return { id, clave };
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe un campo «${datos.etiqueta}»`);
    throw e;
  }
}

/** El tesauro (activo) o el diccionario de un campo tienen que existir. */
async function validarVocabulario(
  tx: Tx,
  tesauroId: number | null | undefined,
  diccionarioId: number | null | undefined,
) {
  if (tesauroId) {
    const { rowCount } = await tx.query(`select 1 from tesauro where id = $1 and activo`, [tesauroId]);
    if (!rowCount) throw new ErrorDeNegocio(422, "El tesauro no existe o está inactivo");
  }
  if (diccionarioId) {
    const { rowCount } = await tx.query(`select 1 from diccionario where id = $1`, [diccionarioId]);
    if (!rowCount) throw new ErrorDeNegocio(422, "El diccionario no existe");
  }
}

export async function cambiarCampo(tx: Tx, id: number, cambios: z.infer<typeof CampoCambios>, autorId: string) {
  const { rows } = await tx.query<{
    clave: string;
    etiqueta: string;
    tipo: string;
    grupo: string;
    orden: number;
    obligatorio: boolean;
    tesauroId: number | null;
    diccionarioId: number | null;
  }>(
    `select clave, etiqueta, tipo, grupo, orden, obligatorio, tesauro_id as "tesauroId", diccionario_id as "diccionarioId"
       from campo_ficha where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El campo no existe");
  // La denominación identifica la pieza en las búsquedas y los reportes: no puede quedar opcional.
  if (actual.clave === "denominacion" && cambios.obligatorio === false)
    throw new ErrorDeNegocio(422, "La denominación identifica la pieza: tiene que seguir siendo obligatoria");
  if (cambios.tesauroId !== undefined && cambios.tesauroId !== actual.tesauroId) {
    if (actual.tipo !== "termino") throw new ErrorDeNegocio(422, `«${actual.etiqueta}» no es un campo de tesauro`);
    if (cambios.tesauroId === null) throw new ErrorDeNegocio(422, "Elige el tesauro del campo");
    // Los términos ya asignados son del tesauro anterior: cambiarlo dejaría fichas con términos de otro tesauro.
    const { rowCount } = await tx.query(
      `select 1 from asignacion_termino where campo_id = $1 and termino_id is not null limit 1`,
      [id],
    );
    if (rowCount)
      throw new ErrorDeNegocio(409, `«${actual.etiqueta}» ya tiene términos asignados: no se puede cambiar su tesauro`);
  }
  if (cambios.diccionarioId !== undefined && cambios.diccionarioId !== actual.diccionarioId) {
    if (actual.tipo !== "diccionario")
      throw new ErrorDeNegocio(422, `«${actual.etiqueta}» no es un campo de diccionario que se pueda cambiar`);
    if (cambios.diccionarioId === null) throw new ErrorDeNegocio(422, "Elige el diccionario del campo");
  }
  // Solo lo que cambia: un campo cuyo tesauro se desactivó después se sigue pudiendo ajustar.
  await validarVocabulario(
    tx,
    cambios.tesauroId !== actual.tesauroId ? cambios.tesauroId : undefined,
    cambios.diccionarioId !== actual.diccionarioId ? cambios.diccionarioId : undefined,
  );
  if (cambios.etiqueta !== undefined) {
    const { rowCount } = await tx.query(
      `select 1 from campo_ficha where id <> $1 and lower(public.matp_unaccent(etiqueta)) = lower(public.matp_unaccent($2))`,
      [id, cambios.etiqueta],
    );
    if (rowCount) throw new ErrorDeNegocio(409, `Ya existe un campo «${cambios.etiqueta}»`);
  }
  const d = diferencias(actual, cambios);
  if (!d.cambio) return;
  await tx.query(
    `update campo_ficha set etiqueta = coalesce($2, etiqueta), grupo = coalesce($3, grupo),
            orden = coalesce($4, orden), obligatorio = coalesce($5, obligatorio),
            tesauro_id = coalesce($6, tesauro_id), diccionario_id = coalesce($7, diccionario_id)
      where id = $1`,
    [
      id,
      d.nuevo.etiqueta ?? null,
      d.nuevo.grupo ?? null,
      d.nuevo.orden ?? null,
      d.nuevo.obligatorio ?? null,
      d.nuevo.tesauroId ?? null,
      d.nuevo.diccionarioId ?? null,
    ],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "campo_ficha",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Solo los campos adicionales se desactivan; los base se ajustan, pero no se quitan (RF-54). */
export async function activarCampo(tx: Tx, id: number, activo: boolean, autorId: string) {
  const { rows } = await tx.query<{ etiqueta: string; es_base: boolean; activo: boolean }>(
    `select etiqueta, es_base, activo from campo_ficha where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El campo no existe");
  if (actual.es_base)
    throw new ErrorDeNegocio(422, `«${actual.etiqueta}» es un campo base: se puede ajustar, pero no desactivar`);
  if (actual.activo === activo) return;
  if (!activo) {
    // Un criterio de duplicado activo compararía por un campo que ya no está en la ficha (RF-58).
    const { rowCount } = await tx.query(
      `select 1 from criterio_duplicado c join campo_ficha f on f.clave = any(c.campos) where c.activo and f.id = $1`,
      [id],
    );
    if (rowCount)
      throw new ErrorDeNegocio(
        409,
        `«${actual.etiqueta}» se usa en un criterio de duplicado: quítalo de las reglas de importación antes de desactivarlo`,
      );
  }
  await tx.query(`update campo_ficha set activo = $2 where id = $1`, [id, activo]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "campo_ficha",
    registroId: id,
    operacion: activo ? "activar" : "desactivar",
    anterior: { activo: actual.activo },
    nuevo: { activo },
  });
}

// ---------------------------------------------------------------- tipos de identificador (RF-55)

async function validarRegimenes(tx: Tx, ids: number[]) {
  const { rows } = await tx.query<{ n: number }>(
    `select count(*)::int as n from regimen_tenencia where id = any($1::bigint[])`,
    [ids],
  );
  if (rows[0]!.n !== ids.length) throw new ErrorDeNegocio(422, "Hay un régimen de tenencia que no existe");
}

async function fijarRegimenesDeTipo(tx: Tx, tipoId: number, regimenIds: number[]) {
  await tx.query(`delete from tipo_identificador_regimen where tipo_id = $1 and regimen_id <> all($2::bigint[])`, [
    tipoId,
    regimenIds,
  ]);
  await tx.query(
    `insert into tipo_identificador_regimen (tipo_id, regimen_id) select $1, unnest($2::bigint[]) on conflict do nothing`,
    [tipoId, regimenIds],
  );
}

const nombreRepetido = (nombre: string) => new ErrorDeNegocio(409, `Ya existe el tipo de identificador «${nombre}»`);

/** Las reglas tal como se guardan: sin formato, no hay etiqueta de formato. La auditoría registra esto mismo. */
function reglasDeTipo(datos: z.infer<typeof TipoIdentificadorDatos>) {
  return {
    nombre: datos.nombre,
    unico: datos.unico,
    correlativo: datos.correlativo,
    inmutable: datos.inmutable,
    formato: datos.formato || null,
    formatoEtiqueta: datos.formato ? (datos.formatoEtiqueta ?? null) : null,
    regimenIds: ordenados(datos.regimenIds),
  };
}

export async function crearTipoIdentificador(tx: Tx, datos: z.infer<typeof TipoIdentificadorDatos>, autorId: string) {
  const t = reglasDeTipo(datos);
  await validarRegimenes(tx, t.regimenIds);
  let id: number;
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into tipo_identificador (nombre, unico, correlativo, inmutable, formato, formato_etiqueta, orden)
       values ($1, $2, $3, $4, $5, $6, (select coalesce(max(orden), 0) + 1 from tipo_identificador))
       returning id`,
      [t.nombre, t.unico, t.correlativo, t.inmutable, t.formato, t.formatoEtiqueta],
    );
    id = rows[0]!.id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw nombreRepetido(t.nombre);
    throw e;
  }
  await fijarRegimenesDeTipo(tx, id, t.regimenIds);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "tipo_identificador",
    registroId: id,
    operacion: "crear",
    nuevo: t,
  });
  return id;
}

export async function cambiarTipoIdentificador(
  tx: Tx,
  id: number,
  datos: z.infer<typeof TipoIdentificadorDatos>,
  autorId: string,
) {
  const { rows } = await tx.query<{
    nombre: string;
    unico: boolean;
    correlativo: boolean;
    inmutable: boolean;
    formato: string | null;
    formatoEtiqueta: string | null;
    regimenIds: number[];
  }>(
    `select nombre, unico, correlativo, inmutable, formato, formato_etiqueta as "formatoEtiqueta",
            array(select regimen_id::int from tipo_identificador_regimen where tipo_id = t.id order by regimen_id) as "regimenIds"
       from tipo_identificador t where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El tipo de identificador no existe");
  const t = reglasDeTipo(datos);
  await validarRegimenes(tx, t.regimenIds);
  const d = diferencias(actual, t);
  if (!d.cambio) return;

  try {
    await tx.query(
      `update tipo_identificador
          set nombre = $2, unico = $3, correlativo = $4, inmutable = $5, formato = $6, formato_etiqueta = $7
        where id = $1`,
      [id, t.nombre, t.unico, t.correlativo, t.inmutable, t.formato, t.formatoEtiqueta],
    );
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw nombreRepetido(t.nombre);
    throw e;
  }
  // `identificador.unico` es una copia de la regla del tipo (el índice único no puede mirar otra tabla): se actualiza
  // junto con ella. Si ya hay dos piezas con el mismo código, el índice lo rechaza y no se cambia nada.
  if (datos.unico !== actual.unico)
    try {
      await tx.query(`update identificador set unico = $2 where tipo_id = $1`, [id, datos.unico]);
    } catch (e) {
      if (esViolacionDeUnicidad(e))
        throw new ErrorDeNegocio(
          409,
          "Hay piezas que comparten un código de este tipo: corrígelas antes de marcarlo como único",
        );
      throw e;
    }
  await fijarRegimenesDeTipo(tx, id, t.regimenIds);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "tipo_identificador",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Un tipo inactivo no se ofrece en fichas nuevas; los códigos ya asignados se conservan (RF-55). */
export async function activarTipoIdentificador(tx: Tx, id: number, activo: boolean, autorId: string) {
  const { rows } = await tx.query<{ activo: boolean }>(
    `select activo from tipo_identificador where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El tipo de identificador no existe");
  if (actual.activo === activo) return;
  await tx.query(`update tipo_identificador set activo = $2 where id = $1`, [id, activo]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "tipo_identificador",
    registroId: id,
    operacion: activo ? "activar" : "desactivar",
    anterior: { activo: actual.activo },
    nuevo: { activo },
  });
}

// ---------------------------------------------------------------- regímenes de tenencia (RF-56)

async function validarTipos(tx: Tx, ids: number[]) {
  const { rows } = await tx.query<{ n: number }>(
    `select count(*)::int as n from tipo_identificador where id = any($1::bigint[])`,
    [ids],
  );
  if (rows[0]!.n !== ids.length) throw new ErrorDeNegocio(422, "Hay un tipo de identificador que no existe");
}

async function fijarTiposDeRegimen(tx: Tx, regimenId: number, tipoIds: number[]) {
  await tx.query(`delete from tipo_identificador_regimen where regimen_id = $1 and tipo_id <> all($2::bigint[])`, [
    regimenId,
    tipoIds,
  ]);
  await tx.query(
    `insert into tipo_identificador_regimen (tipo_id, regimen_id) select unnest($2::bigint[]), $1 on conflict do nothing`,
    [regimenId, tipoIds],
  );
}

const regimenRepetido = (nombre: string) => new ErrorDeNegocio(409, `Ya existe el régimen «${nombre}»`);

export async function crearRegimen(tx: Tx, datos: z.infer<typeof RegimenTenenciaDatos>, autorId: string) {
  const tipoIdentificadorIds = ordenados(datos.tipoIdentificadorIds);
  await validarTipos(tx, tipoIdentificadorIds);
  let id: number;
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into regimen_tenencia (nombre, descripcion, orden)
       values ($1, $2, (select coalesce(max(orden), 0) + 1 from regimen_tenencia)) returning id`,
      [datos.nombre, datos.descripcion || null],
    );
    id = rows[0]!.id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw regimenRepetido(datos.nombre);
    throw e;
  }
  await fijarTiposDeRegimen(tx, id, tipoIdentificadorIds);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "regimen_tenencia",
    registroId: id,
    operacion: "crear",
    nuevo: { ...datos, tipoIdentificadorIds },
  });
  return id;
}

export async function cambiarRegimen(tx: Tx, id: number, datos: z.infer<typeof RegimenTenenciaDatos>, autorId: string) {
  const { rows } = await tx.query<{ nombre: string; descripcion: string | null; tipoIdentificadorIds: number[] }>(
    `select nombre, descripcion,
            array(select tipo_id::int from tipo_identificador_regimen where regimen_id = r.id order by tipo_id) as "tipoIdentificadorIds"
       from regimen_tenencia r where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El régimen no existe");
  const tipoIdentificadorIds = ordenados(datos.tipoIdentificadorIds);
  await validarTipos(tx, tipoIdentificadorIds);
  const d = diferencias(actual, { ...datos, descripcion: datos.descripcion || null, tipoIdentificadorIds });
  if (!d.cambio) return;
  try {
    await tx.query(`update regimen_tenencia set nombre = $2, descripcion = $3 where id = $1`, [
      id,
      datos.nombre,
      datos.descripcion || null,
    ]);
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw regimenRepetido(datos.nombre);
    throw e;
  }
  await fijarTiposDeRegimen(tx, id, tipoIdentificadorIds);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "regimen_tenencia",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Un régimen inactivo no se ofrece en fichas nuevas; las piezas que ya lo tienen lo conservan. */
export async function activarRegimen(tx: Tx, id: number, activo: boolean, autorId: string) {
  const { rows } = await tx.query<{ activo: boolean }>(`select activo from regimen_tenencia where id = $1 for update`, [
    id,
  ]);
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "El régimen no existe");
  if (actual.activo === activo) return;
  if (!activo) {
    const { rows: activos } = await tx.query<{ n: number }>(
      `select count(*)::int as n from regimen_tenencia where activo and id <> $1`,
      [id],
    );
    if (!activos[0]!.n) throw new ErrorDeNegocio(409, "Debe quedar al menos un régimen de tenencia activo");
  }
  await tx.query(`update regimen_tenencia set activo = $2 where id = $1`, [id, activo]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "regimen_tenencia",
    registroId: id,
    operacion: activo ? "activar" : "desactivar",
    anterior: { activo: actual.activo },
    nuevo: { activo },
  });
}

// ---------------------------------------------------------------- reglas de importación (RF-58)

export async function leerReglasImportacion(tx: Pick<Tx, "query">): Promise<z.infer<typeof ReglasImportacion>> {
  const { rows } = await tx.query<z.infer<typeof ReglasImportacion>>(
    `select r.requiere_aprobacion as "requiereAprobacion", r.permiso_aprobacion as "permisoAprobacion",
            coalesce((select json_agg(json_build_object('campos', c.campos, 'comparacion', c.comparacion,
                                                        'umbral', c.umbral::float8) order by c.id)
                        from criterio_duplicado c where c.activo), '[]') as "criteriosDuplicado"
       from regla_importacion r`,
  );
  return rows[0]!;
}

export async function cambiarReglasImportacion(tx: Tx, datos: z.infer<typeof ReglasImportacion>, autorId: string) {
  await tx.query(`select 1 from regla_importacion for update`);
  const actual = await leerReglasImportacion(tx);
  const claves = [...new Set(datos.criteriosDuplicado.flatMap((c) => c.campos))];
  const { rows } = await tx.query<{ clave: string }>(
    `select clave from campo_ficha where activo and clave = any($1::text[])`,
    [claves],
  );
  const faltan = claves.filter((c) => !rows.some((r) => r.clave === c));
  if (faltan.length) throw new ErrorDeNegocio(422, `No existen o están inactivos los campos: ${faltan.join(", ")}`);

  const d = diferencias(actual, datos);
  if (!d.cambio) return;
  await tx.query(`update regla_importacion set requiere_aprobacion = $1, permiso_aprobacion = $2`, [
    datos.requiereAprobacion,
    datos.permisoAprobacion,
  ]);
  // Los criterios anteriores se desactivan, no se borran: los lotes ya clasificados los citan.
  if (d.nuevo.criteriosDuplicado) {
    await tx.query(`update criterio_duplicado set activo = false where activo`);
    for (const c of datos.criteriosDuplicado)
      await tx.query(`insert into criterio_duplicado (campos, comparacion, umbral) values ($1, $2, $3)`, [
        c.campos,
        c.comparacion,
        c.umbral,
      ]);
  }
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "regla_importacion",
    registroId: "importacion",
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

// ---------------------------------------------------------------- institución (RF-59)

export async function leerInstitucion(tx: Pick<Tx, "query">): Promise<z.infer<typeof Institucion>> {
  const { rows } = await tx.query<z.infer<typeof Institucion>>(
    `select nombre, sigla, propietario_legal as "propietarioLegal",
            coalesce(datos ->> 'direccion', '') as direccion, coalesce(datos ->> 'telefono', '') as telefono,
            coalesce(datos ->> 'correo', '') as correo, coalesce(datos ->> 'web', '') as web
       from institucion`,
  );
  return rows[0]!;
}

export async function cambiarInstitucion(tx: Tx, datos: z.infer<typeof Institucion>, autorId: string) {
  await tx.query(`select 1 from institucion for update`);
  const actual = await leerInstitucion(tx);
  const d = diferencias(actual, datos);
  if (!d.cambio) return;
  await tx.query(
    `update institucion
        set nombre = $1, sigla = $2, propietario_legal = $3,
            datos = datos || jsonb_build_object('direccion', $4::text, 'telefono', $5::text, 'correo', $6::text, 'web', $7::text)`,
    [datos.nombre, datos.sigla, datos.propietarioLegal, datos.direccion, datos.telefono, datos.correo, datos.web],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "institucion",
    registroId: "institucion",
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}
