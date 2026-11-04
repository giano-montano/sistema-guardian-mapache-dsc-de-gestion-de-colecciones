// Componente `vocabularios`: importación de un tesauro, o de parte de él, desde una hoja de cálculo (RF-17). Conserva la
// jerarquía, los sinónimos y el código del término de origen. Primero valida todas las filas: si alguna tiene un error,
// devuelve la lista y no carga nada; si no, crea todos los términos en la misma transacción, auditados en lote (D-17).
// Los términos que ya existen en el tesauro se omiten, pero sirven de genérico para los nuevos.
import { COLUMNAS_TESAURO, SEPARADOR_SINONIMOS } from "@matp/esquemas";
import { registrarAuditoria, registrarAuditoriaEnLote } from "../auditoria/registrar";
import type { Tx } from "../compartido/db";
import { paraComparar } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";

/** Más filas que esto no caben en un request (guía §1: 300 s en Vercel); un tesauro mayor se importa por partes. */
export const MAX_FILAS = 20_000;
const MAX_ERRORES = 100;
const LIMITE = { etiqueta: 200, nota: 2000, codigo: 300, sinonimos: 50 } as const;

type Columna = keyof typeof COLUMNAS_TESAURO;

interface Nuevo {
  fila: number;
  etiqueta: string;
  nota: string | null;
  codigo: string | null;
  sinonimos: string[];
  /** El genérico como se escribió: por código o por nombre. */
  generico: { codigo: string | null; nombre: string | null };
  /** Resuelto: un término existente (id) o uno nuevo del archivo (su clave de comparación). */
  padre?: { existente: number } | { nuevo: string };
}

/** Ubica cada columna de la plantilla en la primera fila, sin importar el orden, las tildes ni las mayúsculas. */
function columnas(cabecera: string[]) {
  const posicion = new Map(cabecera.map((c, i) => [paraComparar(c), i]));
  const indices = {} as Record<Columna, number | undefined>;
  for (const [clave, titulo] of Object.entries(COLUMNAS_TESAURO) as [Columna, string][])
    indices[clave] = posicion.get(paraComparar(titulo));
  return indices;
}

export async function importarTesauro(
  tx: Tx,
  tesauroId: number,
  filas: string[][],
  nombreArchivo: string,
  autorId: string,
) {
  const { rows: tesauros } = await tx.query<{ activo: boolean }>(
    `select activo from tesauro where id = $1 for update`,
    [tesauroId],
  );
  if (!tesauros[0]) throw new ErrorDeNegocio(404, "El tesauro no existe");
  if (!tesauros[0].activo) throw new ErrorDeNegocio(409, "El tesauro está inactivo: actívalo para importar términos");

  const [cabecera = [], ...datos] = filas;
  const col = columnas(cabecera);
  if (col.termino === undefined)
    throw new ErrorDeNegocio(
      422,
      `La primera fila tiene que tener los títulos de la plantilla; falta la columna «${COLUMNAS_TESAURO.termino}»`,
    );
  if (datos.length > MAX_FILAS)
    throw new ErrorDeNegocio(
      422,
      `El archivo tiene más de ${MAX_FILAS.toLocaleString("es-PE")} filas: impórtalo por partes`,
    );
  const celda = (fila: string[], c: Columna) => (col[c] === undefined ? "" : (fila[col[c]] ?? "").trim());
  const sinonimosDe = (fila: string[]) =>
    celda(fila, "sinonimos")
      .split(SEPARADOR_SINONIMOS)
      .map((s) => s.trim())
      .filter(Boolean);

  // Las claves para comparar nombres las calcula la BD con la misma función de sus índices únicos (matp_unaccent): así lo
  // que aquí se ve distinto no choca al insertar (en JS, «ø» o «ß» no se pliegan igual).
  const textos = new Set(
    datos.flatMap((fila) => [celda(fila, "termino"), celda(fila, "generico"), ...sinonimosDe(fila)]),
  );
  const { rows: claves } = await tx.query<{ texto: string; clave: string }>(
    `select t as texto, lower(public.matp_unaccent(t)) as clave from unnest($1::text[]) as t`,
    [[...textos].filter(Boolean)],
  );
  const claveDe = new Map(claves.map((r) => [r.texto, r.clave]));
  const comparar = (texto: string) => claveDe.get(texto) ?? paraComparar(texto);

  // Lo que ya tiene el tesauro: términos por nombre y por código, y sinónimos.
  const { rows: existentes } = await tx.query<{ id: number; clave: string; codigo_origen: string | null }>(
    `select id::int, lower(public.matp_unaccent(etiqueta)) as clave, codigo_origen from termino where tesauro_id = $1`,
    [tesauroId],
  );
  const { rows: sinonimosExistentes } = await tx.query<{ clave: string; termino: string }>(
    `select lower(public.matp_unaccent(s.etiqueta)) as clave, t.etiqueta as termino
       from sinonimo s join termino t on t.id = s.termino_id where s.tesauro_id = $1`,
    [tesauroId],
  );
  const existentePorNombre = new Map(existentes.map((t) => [t.clave, t.id]));
  const existentePorCodigo = new Map(existentes.filter((t) => t.codigo_origen).map((t) => [t.codigo_origen!, t.id]));
  const sinonimoDe = new Map(sinonimosExistentes.map((s) => [s.clave, s.termino]));

  const errores: { fila: number; mensaje: string }[] = [];
  const error = (fila: number, mensaje: string) => errores.push({ fila, mensaje });
  const nuevos = new Map<string, Nuevo>();
  const nuevoPorCodigo = new Map<string, string>();
  const sinonimosNuevos = new Map<string, number>();
  let omitidos = 0;

  // 1. Cada fila por sí sola: el término, sus límites y sus sinónimos.
  for (const [i, fila] of datos.entries()) {
    const numero = i + 2; // la fila 1 son los títulos
    if (fila.every((c) => !c.trim())) continue;
    const etiqueta = celda(fila, "termino");
    if (!etiqueta) {
      error(numero, `Falta el término`);
      continue;
    }
    const clave = comparar(etiqueta);
    if (existentePorNombre.has(clave)) {
      // El término existente puede no tener código (se creó a mano): el del archivo sirve para ubicarlo como genérico.
      const codigo = celda(fila, "codigo");
      if (codigo && !existentePorCodigo.has(codigo)) existentePorCodigo.set(codigo, existentePorNombre.get(clave)!);
      omitidos++;
      continue;
    }
    if (sinonimoDe.has(clave)) {
      error(numero, `«${etiqueta}» ya es sinónimo de «${sinonimoDe.get(clave)}» en el tesauro`);
      continue;
    }
    if (nuevos.has(clave)) {
      error(numero, `«${etiqueta}» está repetido: ya aparece en la fila ${nuevos.get(clave)!.fila}`);
      continue;
    }
    const nuevo: Nuevo = {
      fila: numero,
      etiqueta,
      nota: celda(fila, "nota") || null,
      codigo: celda(fila, "codigo") || null,
      sinonimos: sinonimosDe(fila),
      generico: { codigo: celda(fila, "codigoGenerico") || null, nombre: celda(fila, "generico") || null },
    };
    if (etiqueta.length > LIMITE.etiqueta) error(numero, `El término pasa de ${LIMITE.etiqueta} caracteres`);
    if (nuevo.nota && nuevo.nota.length > LIMITE.nota)
      error(numero, `La nota de alcance pasa de ${LIMITE.nota} caracteres`);
    if (nuevo.codigo && nuevo.codigo.length > LIMITE.codigo)
      error(numero, `El código pasa de ${LIMITE.codigo} caracteres`);
    if (nuevo.sinonimos.length > LIMITE.sinonimos) error(numero, `Tiene más de ${LIMITE.sinonimos} sinónimos`);
    if (nuevo.codigo) {
      if (existentePorCodigo.has(nuevo.codigo) || nuevoPorCodigo.has(nuevo.codigo))
        error(numero, `El código de origen «${nuevo.codigo}» ya es de otro término`);
      else nuevoPorCodigo.set(nuevo.codigo, clave);
    }
    nuevos.set(clave, nuevo);
  }

  // 2. Los sinónimos, contra todos los términos y sinónimos (los del tesauro y los del archivo).
  for (const [claveTermino, nuevo] of nuevos)
    for (const sinonimo of nuevo.sinonimos) {
      const clave = comparar(sinonimo);
      if (sinonimo.length > LIMITE.etiqueta)
        error(nuevo.fila, `El sinónimo «${sinonimo}» pasa de ${LIMITE.etiqueta} caracteres`);
      else if (clave === claveTermino) error(nuevo.fila, `El sinónimo «${sinonimo}» repite el término`);
      else if (existentePorNombre.has(clave) || nuevos.has(clave))
        error(nuevo.fila, `El sinónimo «${sinonimo}» es un término preferido del tesauro`);
      else if (sinonimoDe.has(clave)) error(nuevo.fila, `«${sinonimo}» ya es sinónimo de «${sinonimoDe.get(clave)}»`);
      else if (sinonimosNuevos.has(clave))
        error(nuevo.fila, `El sinónimo «${sinonimo}» se repite: también está en la fila ${sinonimosNuevos.get(clave)}`);
      else sinonimosNuevos.set(clave, nuevo.fila);
    }

  // 3. El genérico de cada término: por código si lo tiene, si no por nombre; en el archivo o ya en el tesauro.
  for (const [clave, nuevo] of nuevos) {
    const { codigo, nombre } = nuevo.generico;
    if (codigo) {
      if (nuevoPorCodigo.has(codigo)) nuevo.padre = { nuevo: nuevoPorCodigo.get(codigo)! };
      else if (existentePorCodigo.has(codigo)) nuevo.padre = { existente: existentePorCodigo.get(codigo)! };
      else error(nuevo.fila, `No hay ningún término con el código «${codigo}» como genérico`);
    } else if (nombre) {
      const claveGenerico = comparar(nombre);
      if (nuevos.has(claveGenerico)) nuevo.padre = { nuevo: claveGenerico };
      else if (existentePorNombre.has(claveGenerico))
        nuevo.padre = { existente: existentePorNombre.get(claveGenerico)! };
      else error(nuevo.fila, `El genérico «${nombre}» no está en el archivo ni en el tesauro`);
    }
    if (nuevo.padre && "nuevo" in nuevo.padre && nuevo.padre.nuevo === clave)
      error(nuevo.fila, `«${nuevo.etiqueta}» no puede ser su propio genérico`);
  }

  // 4. Sin ciclos entre los términos nuevos (los existentes ya no los tienen: RF-16).
  for (const [clave, nuevo] of nuevos) {
    const vistos = new Set([clave]);
    let padre = nuevo.padre;
    while (padre && "nuevo" in padre && padre.nuevo !== clave) {
      if (vistos.has(padre.nuevo)) break; // el ciclo se informa en la fila que lo cierra
      vistos.add(padre.nuevo);
      padre = nuevos.get(padre.nuevo)?.padre;
    }
    if (padre && "nuevo" in padre && padre.nuevo === clave && vistos.size > 1)
      error(nuevo.fila, `Relación circular: «${nuevo.etiqueta}» termina siendo genérico de sí mismo`);
  }

  if (errores.length)
    throw new ErrorDeNegocio(
      422,
      errores.length === 1
        ? "El archivo tiene 1 error: no se cargó nada. Corrígelo y vuelve a importarlo"
        : `El archivo tiene ${errores.length} errores: no se cargó nada. Corrígelos y vuelve a importarlo`,
      errores
        .sort((a, b) => a.fila - b.fila)
        .slice(0, MAX_ERRORES)
        .map((e) => ({ campo: `fila ${e.fila}`, mensaje: e.mensaje })),
    );
  if (!nuevos.size) return { creados: 0, omitidos, sinonimos: 0 };

  // 5. Se insertan por niveles, de los genéricos a los específicos, para conocer el id de cada padre.
  const ids = new Map<string, number>();
  let pendientes = [...nuevos.entries()];
  while (pendientes.length) {
    const listos = pendientes.filter(([, n]) => !n.padre || "existente" in n.padre || ids.has(n.padre.nuevo));
    // No puede pasar después de la validación de ciclos; si pasara, se corta en vez de girar para siempre.
    if (!listos.length) throw new Error("Importación de tesauro: quedaron términos sin genérico insertable");
    const { rows } = await tx.query<{ id: number; etiqueta: string }>(
      `insert into termino (tesauro_id, etiqueta, padre_id, nota_alcance, codigo_origen)
       select $1, * from unnest($2::text[], $3::bigint[], $4::text[], $5::text[])
       returning id::int, etiqueta`,
      [
        tesauroId,
        listos.map(([, n]) => n.etiqueta),
        listos.map(([, n]) => (!n.padre ? null : "existente" in n.padre ? n.padre.existente : ids.get(n.padre.nuevo)!)),
        listos.map(([, n]) => n.nota),
        listos.map(([, n]) => n.codigo),
      ],
    );
    const porEtiqueta = new Map(rows.map((r) => [r.etiqueta, r.id]));
    for (const [clave, n] of listos) ids.set(clave, porEtiqueta.get(n.etiqueta)!);
    pendientes = pendientes.filter(([clave]) => !ids.has(clave));
  }

  const sinonimos = [...nuevos.entries()].flatMap(([clave, n]) =>
    n.sinonimos.map((s) => [ids.get(clave)!, s] as const),
  );
  if (sinonimos.length)
    await tx.query(
      `insert into sinonimo (termino_id, tesauro_id, etiqueta) select t, $1, e from unnest($2::bigint[], $3::text[]) as u(t, e)`,
      [tesauroId, sinonimos.map(([t]) => t), sinonimos.map(([, e]) => e)],
    );

  await registrarAuditoriaEnLote(
    tx,
    [...nuevos.entries()].map(([clave, n]) => ({
      usuarioId: autorId,
      entidad: "termino",
      registroId: ids.get(clave)!,
      operacion: "crear" as const,
      nuevo: {
        tesauroId,
        etiqueta: n.etiqueta,
        padreId: !n.padre ? null : "existente" in n.padre ? n.padre.existente : ids.get(n.padre.nuevo)!,
        notaAlcance: n.nota,
        codigoOrigen: n.codigo,
        sinonimos: n.sinonimos,
        importadoDe: nombreArchivo,
      },
    })),
  );
  const resultado = { creados: nuevos.size, omitidos, sinonimos: sinonimos.length };
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "tesauro",
    registroId: tesauroId,
    operacion: "importar",
    nuevo: { archivo: nombreArchivo, ...resultado },
  });
  return resultado;
}
