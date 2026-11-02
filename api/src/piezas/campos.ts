// Componente `piezas`: validación de los campos configurables de la ficha contra el catálogo vigente (RF-12, RF-54).
// Cada error dice el campo y cómo corregirlo. Solo se valida lo que cambia: un valor que ya estaba guardado (por
// ejemplo, un término que después se desactivó) no impide guardar el resto de la ficha (RF-20).
import type { TIPOS_CAMPO, ValoresFicha } from "@matp/esquemas";
import type { z } from "zod";
import type { Tx } from "../compartido/db";

export interface Campo {
  id: number;
  clave: string;
  etiqueta: string;
  tipo: (typeof TIPOS_CAMPO)[number];
  obligatorio: boolean;
  activo: boolean;
  tesauroId: number | null;
  diccionarioId: number | null;
}

export interface Detalle {
  campo: string;
  mensaje: string;
}

/** El catálogo de campos, por clave. */
export async function leerCampos(tx: Pick<Tx, "query">) {
  const { rows } = await tx.query<Campo>(
    `select id::int, clave, etiqueta, tipo, obligatorio, activo, tesauro_id::int as "tesauroId",
            diccionario_id::int as "diccionarioId"
       from campo_ficha order by orden, id`,
  );
  return new Map(rows.map((c) => [c.clave, c]));
}

/** Lo que una pieza ya tiene en sus campos configurables: los valores y, por campo, los términos asignados. */
export interface ValoresActuales {
  valores: Record<string, unknown>;
  terminos: Map<number, number[]>;
}

export const SIN_VALORES: ValoresActuales = { valores: {}, terminos: new Map() };

export async function leerTerminosAsignados(tx: Pick<Tx, "query">, piezaId: number) {
  const { rows } = await tx.query<{ campo_id: number; ids: number[] }>(
    `select campo_id::int, array_agg(termino_id::int order by termino_id) as ids
       from asignacion_termino where pieza_id = $1 and termino_id is not null group by campo_id`,
    [piezaId],
  );
  return new Map(rows.map((r) => [r.campo_id, r.ids]));
}

export const LIMITE_TEXTO = { texto: 1000, medida: 200, texto_largo: 20_000 } as const;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

function esFecha(valor: string) {
  const m = FECHA.exec(valor);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

const ordenados = (ids: number[]) => [...ids].sort((x, y) => x - y).join(",");
const igualesComoConjunto = (a: number[], b: number[]) => ordenados(a) === ordenados(b);

/**
 * Valida los valores que llegan contra el catálogo y los deja listos para guardar: `valores` va a pieza.valores (null
 * quita la clave) y `terminos`, por campo, a asignacion_termino. Los errores se agregan a `detalles`; los valores que
 * no cambian se omiten. `vacios` son las claves que quedan sin valor, para verificar la obligatoriedad.
 */
export async function validarValores(
  tx: Pick<Tx, "query">,
  campos: Map<string, Campo>,
  entrada: z.infer<typeof ValoresFicha>,
  actual: ValoresActuales,
  detalles: Detalle[],
) {
  const valores: Record<string, unknown> = {};
  const terminos = new Map<number, number[]>();
  const vacios: string[] = [];
  const valoresDiccionario: { clave: string; campo: Campo; id: number }[] = [];
  const terminosPedidos: { clave: string; campo: Campo; ids: number[] }[] = [];

  for (const [clave, crudo] of Object.entries(entrada)) {
    const error = (mensaje: string) => detalles.push({ campo: `valores.${clave}`, mensaje });
    const campo = campos.get(clave);
    if (!campo) {
      error(`El campo «${clave}» no existe en el catálogo de la ficha`);
      continue;
    }
    if (campo.tipo === "sistema") {
      error(`«${campo.etiqueta}» no se guarda como valor de la ficha`);
      continue;
    }
    let v = typeof crudo === "string" ? crudo.trim() : crudo;
    if (v === "" || (Array.isArray(v) && !v.length)) v = null;

    if (campo.tipo === "termino") {
      const ids = v === null ? [] : Array.isArray(v) ? [...new Set(v)] : null;
      if (ids === null) {
        error(`Elige términos del tesauro para «${campo.etiqueta}»: no se admite texto libre`);
        continue;
      }
      if (igualesComoConjunto(ids, actual.terminos.get(campo.id) ?? [])) continue;
      if (ids.length && !campo.activo) {
        error(`«${campo.etiqueta}» está inactivo`);
        continue;
      }
      terminos.set(campo.id, ids);
      if (ids.length) terminosPedidos.push({ clave, campo, ids });
      else vacios.push(clave);
      continue;
    }

    if (JSON.stringify(v) === JSON.stringify(actual.valores[clave] ?? null)) continue;
    if (v === null) {
      valores[clave] = null;
      vacios.push(clave);
      continue;
    }
    if (!campo.activo) {
      error(`«${campo.etiqueta}» está inactivo`);
      continue;
    }
    switch (campo.tipo) {
      case "texto":
      case "texto_largo":
      case "medida": {
        if (typeof v !== "string") error(`«${campo.etiqueta}» tiene que ser texto`);
        else if (v.length > LIMITE_TEXTO[campo.tipo])
          error(`«${campo.etiqueta}» admite hasta ${LIMITE_TEXTO[campo.tipo].toLocaleString("es-PE")} caracteres`);
        else valores[clave] = v;
        break;
      }
      case "fecha":
        if (typeof v !== "string" || !esFecha(v))
          error(`«${campo.etiqueta}» tiene que ser una fecha válida, con el formato AAAA-MM-DD`);
        else valores[clave] = v;
        break;
      case "numero":
        if (typeof v !== "number" || !Number.isFinite(v)) error(`«${campo.etiqueta}» tiene que ser un número`);
        else valores[clave] = v;
        break;
      case "si_no":
        if (typeof v !== "boolean") error(`«${campo.etiqueta}» tiene que ser sí o no`);
        else valores[clave] = v;
        break;
      case "diccionario":
        if (typeof v !== "number" || !Number.isInteger(v)) error(`Elige un valor de la lista para «${campo.etiqueta}»`);
        else valoresDiccionario.push({ clave, campo, id: v });
        break;
    }
  }

  if (valoresDiccionario.length) {
    const { rows } = await tx.query<{ id: number; diccionario_id: number; activo: boolean; etiqueta: string }>(
      `select id::int, diccionario_id::int, activo, etiqueta from valor_diccionario where id = any($1::bigint[])`,
      [valoresDiccionario.map((d) => d.id)],
    );
    const porId = new Map(rows.map((r) => [r.id, r]));
    for (const { clave, campo, id } of valoresDiccionario) {
      const valor = porId.get(id);
      if (!valor || valor.diccionario_id !== campo.diccionarioId)
        detalles.push({ campo: `valores.${clave}`, mensaje: `Elige un valor de la lista para «${campo.etiqueta}»` });
      else if (!valor.activo)
        detalles.push({ campo: `valores.${clave}`, mensaje: `«${valor.etiqueta}» está inactivo: elige otro valor` });
      else valores[clave] = id;
    }
  }

  if (terminosPedidos.length) {
    const { rows } = await tx.query<{ id: number; tesauro_id: number; activo: boolean; etiqueta: string }>(
      `select id::int, tesauro_id::int, activo, etiqueta from termino where id = any($1::bigint[])`,
      [terminosPedidos.flatMap((t) => t.ids)],
    );
    const porId = new Map(rows.map((r) => [r.id, r]));
    for (const { clave, campo, ids } of terminosPedidos) {
      const yaAsignados = actual.terminos.get(campo.id) ?? [];
      for (const id of ids) {
        const t = porId.get(id);
        if (!t || t.tesauro_id !== campo.tesauroId)
          detalles.push({ campo: `valores.${clave}`, mensaje: `Elige términos del tesauro de «${campo.etiqueta}»` });
        // Un término inactivo no se asigna a registros nuevos, pero la pieza que ya lo tiene lo conserva (RF-20).
        else if (!t.activo && !yaAsignados.includes(id))
          detalles.push({ campo: `valores.${clave}`, mensaje: `«${t.etiqueta}» está inactivo: elige otro término` });
      }
    }
  }

  return { valores, terminos, vacios };
}

/**
 * Reemplaza los términos asignados de los campos que cambiaron. Los valores históricos sin término (los que trae la
 * importación y aún no se normalizan, RF-21) no se tocan. Lo que se quita queda en la auditoría de la pieza.
 */
export async function guardarTerminos(tx: Tx, piezaId: number, terminos: Map<number, number[]>, autorId: string) {
  for (const [campoId, ids] of terminos) {
    await tx.query(
      `delete from asignacion_termino
        where pieza_id = $1 and campo_id = $2 and termino_id is not null and not termino_id = any($3::bigint[])`,
      [piezaId, campoId, ids],
    );
    await tx.query(
      `insert into asignacion_termino (pieza_id, campo_id, termino_id, valor_original, asignado_por, asignado_en)
       select $1, $2, t.id, t.etiqueta, $4, now()
         from termino t
        where t.id = any($3::bigint[])
          and not exists (select 1 from asignacion_termino a where a.pieza_id = $1 and a.campo_id = $2 and a.termino_id = t.id)`,
      [piezaId, campoId, ids, autorId],
    );
  }
}
