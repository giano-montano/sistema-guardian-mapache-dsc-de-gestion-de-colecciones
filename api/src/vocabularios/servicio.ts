// Componente `vocabularios`: escrituras sobre tesauros (RF-15), términos jerárquicos con sinónimos (RF-16, RF-20),
// diccionarios cerrados (RF-18) y la normalización de valores históricos (RF-21).
// Cada escritura recibe un `Tx`, valida contra la BD dentro de la transacción y audita lo que cambió (D-17).
import type {
  DiccionarioNuevo,
  Normalizacion,
  TerminoDatos,
  TesauroDatos,
  ValorDiccionarioDatos,
} from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria, registrarAuditoriaEnLote } from "../auditoria/registrar";
import { esViolacionDeReferencia, esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { claveTecnica } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";

/** Activa o desactiva una fila de `tabla` y lo audita. Nada se elimina: lo inactivo no se ofrece en registros nuevos. */
async function cambiarActivo(
  tx: Tx,
  tabla: "tesauro" | "termino" | "valor_diccionario",
  id: number,
  activo: boolean,
  autorId: string,
) {
  const { rows } = await tx.query<{ activo: boolean }>(`select activo from ${tabla} where id = $1 for update`, [id]);
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, NO_EXISTE[tabla]);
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

const NO_EXISTE = {
  tesauro: "El tesauro no existe",
  termino: "El término no existe",
  valor_diccionario: "El valor no existe",
} as const;

// ---------------------------------------------------------------- tesauros (RF-15)

export async function crearTesauro(tx: Tx, datos: z.infer<typeof TesauroDatos>, autorId: string) {
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into tesauro (nombre, fuente, version) values ($1, $2, $3) returning id`,
      [datos.nombre, datos.fuente, datos.version || null],
    );
    const id = rows[0]!.id;
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "tesauro",
      registroId: id,
      operacion: "crear",
      nuevo: { ...datos, version: datos.version || null },
    });
    return id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe el tesauro «${datos.nombre}»`);
    throw e;
  }
}

export async function cambiarTesauro(tx: Tx, id: number, datos: z.infer<typeof TesauroDatos>, autorId: string) {
  const { rows } = await tx.query<{ nombre: string; fuente: string; version: string | null }>(
    `select nombre, fuente, version from tesauro where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, NO_EXISTE.tesauro);
  const nuevo = { nombre: datos.nombre, fuente: datos.fuente, version: datos.version || null };
  const d = diferencias(actual, nuevo);
  if (!d.cambio) return;
  try {
    await tx.query(`update tesauro set nombre = $2, fuente = $3, version = $4 where id = $1`, [
      id,
      nuevo.nombre,
      nuevo.fuente,
      nuevo.version,
    ]);
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe el tesauro «${datos.nombre}»`);
    throw e;
  }
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "tesauro",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Un tesauro inactivo no se puede asociar a campos nuevos; los campos y las fichas que ya lo usan lo conservan. */
export const activarTesauro = (tx: Tx, id: number, activo: boolean, autorId: string) =>
  cambiarActivo(tx, "tesauro", id, activo, autorId);

// ---------------------------------------------------------------- términos (RF-16, RF-20)

interface TerminoGuardado {
  etiqueta: string;
  padreId: number | null;
  notaAlcance: string | null;
  codigoOrigen: string | null;
  sinonimos: string[];
}

const comoGuardado = (d: z.infer<typeof TerminoDatos>): TerminoGuardado => ({
  etiqueta: d.etiqueta,
  padreId: d.padreId,
  notaAlcance: d.notaAlcance || null,
  codigoOrigen: d.codigoOrigen || null,
  sinonimos: [...d.sinonimos].sort((a, b) => a.localeCompare(b, "es")),
});

/**
 * El genérico tiene que ser del mismo tesauro y no puede ser el término ni uno de sus específicos: la jerarquía no
 * admite ciclos (RF-16). La CTE recorre los ancestros del genérico propuesto buscando al término.
 */
async function validarPadre(tx: Tx, tesauroId: number, padreId: number | null, terminoId?: number) {
  if (padreId === null) return;
  const { rows } = await tx.query<{ tesauro_id: number }>(`select tesauro_id from termino where id = $1`, [padreId]);
  if (!rows[0] || rows[0].tesauro_id !== tesauroId)
    throw new ErrorDeNegocio(422, "El término genérico tiene que ser del mismo tesauro");
  if (terminoId === undefined) return;
  const { rowCount } = await tx.query(
    `with recursive ancestros(id, padre_id) as (
       select id, padre_id from termino where id = $1
       union
       select t.id, t.padre_id from termino t join ancestros a on t.id = a.padre_id
     )
     select 1 from ancestros where id = $2`,
    [padreId, terminoId],
  );
  if (rowCount)
    throw new ErrorDeNegocio(
      422,
      "Relación circular: el genérico elegido es el mismo término o uno de sus específicos. Elige otro",
    );
}

/** Un sinónimo no puede ser el preferido de otro término del tesauro, ni el preferido ser sinónimo de otro. */
async function validarEtiquetas(tx: Tx, tesauroId: number, t: TerminoGuardado, terminoId?: number) {
  const { rows } = await tx.query<{ etiqueta: string }>(
    `select etiqueta from termino
      where tesauro_id = $1 and id is distinct from $2::bigint
        and lower(public.matp_unaccent(etiqueta)) = any(select lower(public.matp_unaccent(unnest($3::text[]))))
     union all
     select s.etiqueta from sinonimo s
      where s.tesauro_id = $1 and s.termino_id is distinct from $2::bigint
        and lower(public.matp_unaccent(s.etiqueta)) = lower(public.matp_unaccent($4))`,
    [tesauroId, terminoId ?? null, t.sinonimos, t.etiqueta],
  );
  if (rows[0]) throw new ErrorDeNegocio(409, `«${rows[0].etiqueta}» ya es un término o un sinónimo de este tesauro`);
}

async function fijarSinonimos(tx: Tx, terminoId: number, tesauroId: number, sinonimos: string[]) {
  await tx.query(`delete from sinonimo where termino_id = $1`, [terminoId]);
  try {
    await tx.query(`insert into sinonimo (termino_id, tesauro_id, etiqueta) select $1, $2, unnest($3::text[])`, [
      terminoId,
      tesauroId,
      sinonimos,
    ]);
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, "Uno de los sinónimos ya lleva a otro término");
    throw e;
  }
}

const terminoRepetido = (etiqueta: string) =>
  new ErrorDeNegocio(409, `El término «${etiqueta}» ya existe en el tesauro`);

export async function crearTermino(tx: Tx, tesauroId: number, datos: z.infer<typeof TerminoDatos>, autorId: string) {
  const { rowCount } = await tx.query(`select 1 from tesauro where id = $1`, [tesauroId]);
  if (!rowCount) throw new ErrorDeNegocio(404, NO_EXISTE.tesauro);
  const t = comoGuardado(datos);
  await validarPadre(tx, tesauroId, t.padreId);
  await validarEtiquetas(tx, tesauroId, t);
  let id: number;
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into termino (tesauro_id, etiqueta, padre_id, nota_alcance, codigo_origen)
       values ($1, $2, $3, $4, $5) returning id`,
      [tesauroId, t.etiqueta, t.padreId, t.notaAlcance, t.codigoOrigen],
    );
    id = rows[0]!.id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw terminoRepetido(t.etiqueta);
    throw e;
  }
  await fijarSinonimos(tx, id, tesauroId, t.sinonimos);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "termino",
    registroId: id,
    operacion: "crear",
    nuevo: { tesauroId, ...t },
  });
  return id;
}

export async function cambiarTermino(tx: Tx, id: number, datos: z.infer<typeof TerminoDatos>, autorId: string) {
  const { rows } = await tx.query<TerminoGuardado & { tesauroId: number }>(
    `select tesauro_id as "tesauroId", etiqueta, padre_id as "padreId", nota_alcance as "notaAlcance",
            codigo_origen as "codigoOrigen",
            array(select s.etiqueta from sinonimo s where s.termino_id = t.id) as sinonimos
       from termino t where id = $1 for update`,
    [id],
  );
  const fila = rows[0];
  if (!fila) throw new ErrorDeNegocio(404, NO_EXISTE.termino);
  const { tesauroId, ...actual } = fila;
  actual.sinonimos.sort((a, b) => a.localeCompare(b, "es"));
  const t = comoGuardado(datos);
  const d = diferencias({ ...actual }, t);
  if (!d.cambio) return;
  if (t.padreId !== actual.padreId) await validarPadre(tx, tesauroId, t.padreId, id);
  await validarEtiquetas(tx, tesauroId, t, id);
  try {
    await tx.query(
      `update termino set etiqueta = $2, padre_id = $3, nota_alcance = $4, codigo_origen = $5 where id = $1`,
      [id, t.etiqueta, t.padreId, t.notaAlcance, t.codigoOrigen],
    );
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw terminoRepetido(t.etiqueta);
    throw e;
  }
  if (d.nuevo.sinonimos) await fijarSinonimos(tx, id, tesauroId, t.sinonimos);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "termino",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Un término inactivo no se ofrece en fichas nuevas, pero sigue visible en las que ya lo usan (RF-20). */
export const activarTermino = (tx: Tx, id: number, activo: boolean, autorId: string) =>
  cambiarActivo(tx, "termino", id, activo, autorId);

/**
 * Solo se elimina un término que nadie usa y que no tiene específicos: uno en uso se desactiva (RF-20, RN-11). La FK
 * sin cascada desde asignacion_termino lo garantiza también en la BD.
 */
export async function eliminarTermino(tx: Tx, id: number, autorId: string) {
  const { rows } = await tx.query<{
    tesauroId: number;
    etiqueta: string;
    padreId: number | null;
    notaAlcance: string | null;
    codigoOrigen: string | null;
    sinonimos: string[];
    enUso: number;
    especificos: number;
  }>(
    `select tesauro_id as "tesauroId", etiqueta, padre_id as "padreId", nota_alcance as "notaAlcance",
            codigo_origen as "codigoOrigen",
            array(select s.etiqueta from sinonimo s where s.termino_id = t.id order by s.etiqueta) as sinonimos,
            (select count(*)::int from asignacion_termino a where a.termino_id = t.id) as "enUso",
            (select count(*)::int from termino h where h.padre_id = t.id) as especificos
       from termino t where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, NO_EXISTE.termino);
  if (actual.enUso)
    throw new ErrorDeNegocio(
      409,
      `«${actual.etiqueta}» está asignado a ${actual.enUso} pieza(s): no se puede eliminar, pero sí desactivar`,
    );
  if (actual.especificos)
    throw new ErrorDeNegocio(409, `«${actual.etiqueta}» tiene términos específicos: muévelos o elimínalos antes`);
  await tx.query(`delete from sinonimo where termino_id = $1`, [id]);
  try {
    await tx.query(`delete from termino where id = $1`, [id]);
  } catch (e) {
    // Alguien le asignó una pieza o un específico entre la verificación y el borrado.
    if (esViolacionDeReferencia(e))
      throw new ErrorDeNegocio(409, `«${actual.etiqueta}» acaba de empezar a usarse: ya no se puede eliminar`);
    throw e;
  }
  const { enUso: _, especificos: __, ...anterior } = actual;
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "termino",
    registroId: id,
    operacion: "eliminar",
    anterior,
  });
}

// ---------------------------------------------------------------- diccionarios (RF-18)

export async function crearDiccionario(tx: Tx, datos: z.infer<typeof DiccionarioNuevo>, autorId: string) {
  const clave = claveTecnica(datos.nombre, "diccionario");
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into diccionario (clave, nombre) values ($1, $2) returning id`,
      [clave, datos.nombre],
    );
    const id = rows[0]!.id;
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "diccionario",
      registroId: id,
      operacion: "crear",
      nuevo: { clave, nombre: datos.nombre },
    });
    return id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, `Ya existe el diccionario «${datos.nombre}»`);
    throw e;
  }
}

const valorRepetido = (etiqueta: string) => new ErrorDeNegocio(409, `El valor «${etiqueta}» ya está en el diccionario`);

export async function agregarValor(
  tx: Tx,
  diccionarioId: number,
  datos: z.infer<typeof ValorDiccionarioDatos>,
  autorId: string,
) {
  const { rowCount } = await tx.query(`select 1 from diccionario where id = $1 for update`, [diccionarioId]);
  if (!rowCount) throw new ErrorDeNegocio(404, "El diccionario no existe");
  try {
    const { rows } = await tx.query<{ id: number; orden: number }>(
      `insert into valor_diccionario (diccionario_id, etiqueta, orden)
       values ($1, $2, coalesce($3, (select coalesce(max(orden), 0) + 1 from valor_diccionario where diccionario_id = $1)))
       returning id, orden`,
      [diccionarioId, datos.etiqueta, datos.orden ?? null],
    );
    const { id, orden } = rows[0]!;
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "valor_diccionario",
      registroId: id,
      operacion: "crear",
      nuevo: { diccionarioId, etiqueta: datos.etiqueta, orden },
    });
    return id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw valorRepetido(datos.etiqueta);
    throw e;
  }
}

/** Renombrar un valor lo cambia en las fichas que lo usan, porque guardan su id, no su texto. */
export async function cambiarValor(tx: Tx, id: number, datos: z.infer<typeof ValorDiccionarioDatos>, autorId: string) {
  const { rows } = await tx.query<{ etiqueta: string; orden: number }>(
    `select etiqueta, orden from valor_diccionario where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, NO_EXISTE.valor_diccionario);
  const d = diferencias(actual, { etiqueta: datos.etiqueta, orden: datos.orden });
  if (!d.cambio) return;
  try {
    await tx.query(`update valor_diccionario set etiqueta = $2, orden = coalesce($3, orden) where id = $1`, [
      id,
      datos.etiqueta,
      datos.orden ?? null,
    ]);
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw valorRepetido(datos.etiqueta);
    throw e;
  }
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "valor_diccionario",
    registroId: id,
    operacion: "editar",
    anterior: d.anterior,
    nuevo: d.nuevo,
  });
}

/** Un valor inactivo no se ofrece en registros nuevos; las fichas que ya lo tienen lo conservan (RN-11). */
export const activarValor = (tx: Tx, id: number, activo: boolean, autorId: string) =>
  cambiarActivo(tx, "valor_diccionario", id, activo, autorId);

// ---------------------------------------------------------------- normalización de valores históricos (RF-21)

/**
 * Asigna un término a todas las piezas que tienen esos valores sin normalizar en el campo. El valor original se
 * conserva en asignacion_termino (RN-09). Audita una entrada por pieza, para poder reconstruir cada ficha (RNF-11).
 */
/** El campo que se normaliza: tiene que existir, estar activo y tener un tesauro (RF-21). */
export async function campoConTesauro(bd: Pick<Tx, "query">, campoId: number) {
  const { rows } = await bd.query<{ etiqueta: string; tipo: string; tesauro_id: number | null; activo: boolean }>(
    `select etiqueta, tipo, tesauro_id, activo from campo_ficha where id = $1`,
    [campoId],
  );
  const campo = rows[0];
  if (!campo) throw new ErrorDeNegocio(404, "El campo no existe");
  if (campo.tipo !== "termino" || campo.tesauro_id === null)
    throw new ErrorDeNegocio(422, `«${campo.etiqueta}» no es un campo con tesauro`);
  if (!campo.activo) throw new ErrorDeNegocio(422, `«${campo.etiqueta}» está inactivo`);
  return { etiqueta: campo.etiqueta, tesauroId: campo.tesauro_id };
}

export async function normalizar(tx: Tx, datos: z.infer<typeof Normalizacion>, autorId: string) {
  const campo = await campoConTesauro(tx, datos.campoId);
  const { rows: terminos } = await tx.query<{ etiqueta: string; tesauro_id: number; activo: boolean }>(
    `select etiqueta, tesauro_id, activo from termino where id = $1`,
    [datos.terminoId],
  );
  const termino = terminos[0];
  if (!termino || termino.tesauro_id !== campo.tesauroId)
    throw new ErrorDeNegocio(422, `El término no es del tesauro del campo «${campo.etiqueta}»`);
  if (!termino.activo) throw new ErrorDeNegocio(422, `«${termino.etiqueta}» está inactivo: elige un término activo`);

  const { rows: afectadas } = await tx.query<{ pieza_id: number; valores: string[] }>(
    `with asignadas as (
       update asignacion_termino set termino_id = $1, asignado_por = $2, asignado_en = now()
        where campo_id = $3 and termino_id is null and valor_original = any($4::text[])
       returning pieza_id, valor_original
     )
     select pieza_id, array_agg(distinct valor_original order by valor_original) as valores
       from asignadas group by pieza_id order by pieza_id`,
    [datos.terminoId, autorId, datos.campoId, datos.valores],
  );
  if (!afectadas.length) throw new ErrorDeNegocio(409, "Esos valores ya no están pendientes: recarga la lista");
  const ids = afectadas.map((a) => a.pieza_id);
  // La pieza cambió: la importación compara esta fecha para detectar conflictos (RF-34).
  await tx.query(`update pieza set modificado_por = $2, modificado_en = now() where id = any($1::bigint[])`, [
    ids,
    autorId,
  ]);
  await registrarAuditoriaEnLote(
    tx,
    afectadas.map((a) => ({
      usuarioId: autorId,
      entidad: "pieza",
      registroId: a.pieza_id,
      operacion: "normalizar",
      anterior: { campo: campo.etiqueta, valorOriginal: a.valores, terminoId: null },
      nuevo: { campo: campo.etiqueta, valorOriginal: a.valores, terminoId: datos.terminoId, termino: termino.etiqueta },
    })),
  );
  return { piezas: ids.length };
}
