// Componente `piezas`: los identificadores de una pieza y las reglas de su tipo (RF-03 a RF-05, RF-55): unicidad,
// formato, correlativo, inmutabilidad y regímenes de tenencia en que aplica. Registrar uno nuevo no toca los demás.
import type { IdentificadorCambio, IdentificadorCorreccion, IdentificadorNuevo } from "@matp/esquemas";
import type { z } from "zod";
import { registrarAuditoria } from "../auditoria/registrar";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { normalizarCodigo } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";
import { bloquearActiva, marcarModificada } from "./bloqueo";

interface Tipo {
  id: number;
  nombre: string;
  inmutable: boolean;
  correlativo: boolean;
  formato: string | null;
  formatoEtiqueta: string | null;
  activo: boolean;
  regimenIds: number[];
}

/** `bloquear` serializa la asignación del siguiente correlativo: dos personas no reciben el mismo número. */
async function leerTipo(tx: Tx, tipoId: number, bloquear = false) {
  const { rows } = await tx.query<Tipo>(
    `select t.id::int, t.nombre, t.inmutable, t.correlativo, t.formato, t.formato_etiqueta as "formatoEtiqueta", t.activo,
            array(select regimen_id::int from tipo_identificador_regimen where tipo_id = t.id) as "regimenIds"
       from tipo_identificador t where t.id = $1 ${bloquear ? "for update" : ""}`,
    [tipoId],
  );
  return rows[0];
}

function validarFormato(tipo: Tipo, valor: string) {
  if (tipo.formato && !new RegExp(tipo.formato).test(valor))
    throw new ErrorDeNegocio(
      422,
      `«${valor}» no tiene el formato de «${tipo.nombre}»: ${tipo.formatoEtiqueta ?? "revisa el formato configurado"}`,
    );
  const normalizado = normalizarCodigo(valor);
  if (!normalizado) throw new ErrorDeNegocio(422, `El código «${valor}» no tiene letras ni números`);
  return normalizado;
}

/**
 * Siguiente valor de un tipo correlativo: el número final más alto que existe, más uno, escrito como el último código
 * que cumple el formato del tipo («I-00000231» da «I-00000232»). Así respeta el formato del museo aunque haya códigos
 * importados escritos de otra forma («i 232»), sin tener que describir el formato aparte.
 */
async function siguienteCorrelativo(tx: Tx, tipo: Tipo) {
  const { rows } = await tx.query<{ valor_original: string; numero: string }>(
    `select valor_original, substring(valor_normalizado from '([0-9]+)$') as numero from identificador
      where tipo_id = $1 and valor_original ~ '[0-9]+$' and valor_normalizado ~ '[0-9]+$'
      order by substring(valor_normalizado from '([0-9]+)$')::numeric desc
      limit 50`,
    [tipo.id],
  );
  const cumple = (v: string) => !tipo.formato || new RegExp(tipo.formato).test(v);
  const modelo = rows.find((r) => cumple(r.valor_original))?.valor_original;
  if (!rows[0] || !modelo)
    throw new ErrorDeNegocio(
      422,
      `Es el primer «${tipo.nombre}»: escribe el código y los siguientes se asignarán en orden`,
    );
  const digitos = /[0-9]+$/.exec(modelo)![0];
  const siguiente = (BigInt(rows[0].numero) + 1n).toString().padStart(digitos.length, "0");
  return modelo.slice(0, -digitos.length) + siguiente;
}

const traducirRepetido = (e: unknown, valor: string) => {
  if (esViolacionDeUnicidad(e))
    return new ErrorDeNegocio(
      409,
      e.constraint === "identificador_pieza_idx"
        ? `El código «${valor}» ya está en esta ficha`
        : `El código «${valor}» ya está asignado a otra pieza`,
    );
  return e;
};

/**
 * Asigna un identificador a la pieza aplicando las reglas de su tipo (RF-04). Sin valor, si el tipo es correlativo,
 * asigna el siguiente. Devuelve el id y el valor asignado. No audita: lo hace quien la llama, con el resto del cambio.
 */
export async function insertarIdentificador(
  tx: Tx,
  piezaId: number,
  regimenId: number | null,
  { tipoId, valor }: z.infer<typeof IdentificadorNuevo>,
  /** Si viene de una importación, el lote: el identificador queda con fuente «lote» (RF-31). */
  loteId: string | null = null,
) {
  const tipo = await leerTipo(tx, tipoId, !valor);
  if (!tipo || !tipo.activo) throw new ErrorDeNegocio(422, "El tipo de identificador no existe o está inactivo");
  if (regimenId !== null && !tipo.regimenIds.includes(regimenId)) {
    const { rows } = await tx.query<{ nombre: string }>(`select nombre from regimen_tenencia where id = $1`, [
      regimenId,
    ]);
    throw new ErrorDeNegocio(
      422,
      `«${tipo.nombre}» no se asigna a piezas en régimen de ${rows[0]?.nombre ?? "tenencia elegido"}`,
    );
  }
  if (tipo.inmutable) {
    const { rowCount } = await tx.query(`select 1 from identificador where pieza_id = $1 and tipo_id = $2`, [
      piezaId,
      tipoId,
    ]);
    if (rowCount)
      throw new ErrorDeNegocio(
        409,
        `La pieza ya tiene «${tipo.nombre}» y es inmutable: solo se corrige por excepción, con motivo`,
      );
  }
  let asignado = valor;
  if (!asignado) {
    if (!tipo.correlativo) throw new ErrorDeNegocio(422, `Escribe el código de «${tipo.nombre}»`);
    asignado = await siguienteCorrelativo(tx, tipo);
  }
  const normalizado = validarFormato(tipo, asignado);
  try {
    // `unico` se copia del tipo: el índice parcial identificador_unico_idx hace cumplir la unicidad (RF-04).
    const { rows } = await tx.query<{ id: number }>(
      `insert into identificador (pieza_id, tipo_id, valor_original, valor_normalizado, unico, fuente, lote_id)
       select $1, t.id, $3, $4, t.unico, case when $5::uuid is null then 'manual' else 'lote' end, $5
         from tipo_identificador t where t.id = $2 returning id::int`,
      [piezaId, tipoId, asignado, normalizado, loteId],
    );
    return { id: rows[0]!.id, valor: asignado };
  } catch (e) {
    throw traducirRepetido(e, asignado);
  }
}

export async function agregarIdentificador(
  tx: Tx,
  piezaId: number,
  datos: z.infer<typeof IdentificadorNuevo>,
  autorId: string,
) {
  const pieza = await bloquearActiva(tx, piezaId);
  const asignado = await insertarIdentificador(tx, piezaId, pieza.regimenId, datos);
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    nuevo: { identificador: { id: asignado.id, tipoId: datos.tipoId, valor: asignado.valor } },
  });
  return asignado;
}

async function leerIdentificador(tx: Tx, piezaId: number, identificadorId: number) {
  const { rows } = await tx.query<{ tipo_id: number; valor_original: string }>(
    `select tipo_id::int, valor_original from identificador where id = $1 and pieza_id = $2 for update`,
    [identificadorId, piezaId],
  );
  if (!rows[0]) throw new ErrorDeNegocio(404, "El identificador no existe en esta pieza");
  const tipo = (await leerTipo(tx, rows[0].tipo_id))!;
  return { tipo, valorAnterior: rows[0].valor_original };
}

async function reemplazarValor(tx: Tx, identificadorId: number, tipo: Tipo, valor: string) {
  const normalizado = validarFormato(tipo, valor);
  try {
    await tx.query(`update identificador set valor_original = $2, valor_normalizado = $3 where id = $1`, [
      identificadorId,
      valor,
      normalizado,
    ]);
  } catch (e) {
    throw traducirRepetido(e, valor);
  }
}

/** Corrige un identificador que no es inmutable (RF-03). Queda en la auditoría con el valor anterior. */
export async function cambiarIdentificador(
  tx: Tx,
  piezaId: number,
  identificadorId: number,
  { valor }: z.infer<typeof IdentificadorCambio>,
  autorId: string,
) {
  await bloquearActiva(tx, piezaId);
  const { tipo, valorAnterior } = await leerIdentificador(tx, piezaId, identificadorId);
  if (tipo.inmutable)
    throw new ErrorDeNegocio(409, `«${tipo.nombre}» es inmutable: solo se corrige por excepción, con motivo`);
  if (valor === valorAnterior) return;
  await reemplazarValor(tx, identificadorId, tipo, valor);
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    anterior: { identificador: { id: identificadorId, valor: valorAnterior } },
    nuevo: { identificador: { id: identificadorId, valor } },
  });
}

/**
 * Corrección por excepción de un identificador inmutable (RF-05): la ruta exige `piezas:aprobar` y el motivo. La
 * auditoría guarda el valor anterior, el nuevo, el motivo, el usuario y la fecha.
 */
export async function corregirIdentificador(
  tx: Tx,
  piezaId: number,
  identificadorId: number,
  { valor, motivo }: z.infer<typeof IdentificadorCorreccion>,
  autorId: string,
) {
  await bloquearActiva(tx, piezaId);
  const { tipo, valorAnterior } = await leerIdentificador(tx, piezaId, identificadorId);
  if (!tipo.inmutable)
    throw new ErrorDeNegocio(409, `«${tipo.nombre}» no es inmutable: edítalo sin corrección por excepción`);
  if (valor === valorAnterior) throw new ErrorDeNegocio(422, "El valor nuevo es igual al actual");
  await reemplazarValor(tx, identificadorId, tipo, valor);
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "corregir",
    anterior: { identificador: { id: identificadorId, valor: valorAnterior } },
    nuevo: { identificador: { id: identificadorId, valor } },
    motivo,
  });
}
