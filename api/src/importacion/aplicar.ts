// Componente `importacion`: decidir los duplicados (RF-33), aprobar o cancelar el lote (RF-36) y aplicarlo al catálogo
// por bloques que se pueden retomar (guía §1, RNF-19).
//
// Nada corre después de responder: cada llamada a `aplicarBloques` toma el lease del lote, aplica bloques de filas
// durante unos segundos y devuelve el avance; la pantalla vuelve a llamar hasta terminar. Cada bloque es una
// transacción: si el proceso muere, el bloque en curso se revierte entero y la próxima llamada sigue desde ahí. Una
// fila que falla no detiene el bloque: se revierte sola (savepoint) y queda con su motivo en el reporte (RF-38).
import { randomUUID } from "node:crypto";
import { type Permiso, PiezaNueva } from "@matp/esquemas";
import { registrarAuditoria } from "../auditoria/registrar";
import { pool, transaccion, type Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import type { Principal } from "../http/tipos";
import { leerTerminosAsignados } from "../piezas/campos";
import { insertarIdentificador } from "../piezas/identificadores";
import { completarImportada } from "../piezas/importadas";
import { cambiarPieza, crearPieza } from "../piezas/servicio";
import { contar } from "./lotes";
import type { DatosFila, Observacion } from "./mapeo";

const BLOQUE = 200;
/** Lo que una llamada aplica antes de responder: muy por debajo de los 300 s de Vercel (guía §1). */
const PRESUPUESTO_MS = 20_000;
const LEASE_S = 60;

async function bloquearLote(tx: Tx, loteId: string) {
  const { rows } = await tx.query<{ estado: string }>(`select estado from lote_importacion where id = $1 for update`, [
    loteId,
  ]);
  if (!rows[0]) throw new ErrorDeNegocio(404, "El lote no existe");
  return rows[0];
}

// ---------------------------------------------------------------- decidir un duplicado o un conflicto (RF-33)

export async function decidirFila(
  tx: Tx,
  loteId: string,
  numero: number,
  decision: "crear" | "actualizar" | "descartar",
  piezaId: number | null,
  autorId: string,
) {
  const lote = await bloquearLote(tx, loteId);
  if (lote.estado !== "listo") throw new ErrorDeNegocio(409, "Las decisiones se toman antes de aprobar el lote");
  const { rows } = await tx.query<{ clase: string; candidatos: { piezaId: number | null }[]; decision: string | null }>(
    `select clase, candidatos, decision from fila_importacion where lote_id = $1 and numero = $2 for update`,
    [loteId, numero],
  );
  const fila = rows[0];
  if (!fila) throw new ErrorDeNegocio(404, "La fila no existe en el lote");
  if (fila.clase !== "duplicado" && fila.clase !== "conflicto")
    throw new ErrorDeNegocio(409, "Solo los posibles duplicados y los conflictos esperan una decisión");
  if (decision === "actualizar") {
    if (!fila.candidatos.some((c) => c.piezaId === piezaId))
      throw new ErrorDeNegocio(422, "Elige una de las piezas candidatas");
    const { rowCount } = await tx.query(`select 1 from pieza where id = $1 and baja_en is null`, [piezaId]);
    if (!rowCount) throw new ErrorDeNegocio(422, "La pieza no existe o está dada de baja");
  }
  await tx.query(
    `update fila_importacion set decision = $3, decision_pieza_id = $4 where lote_id = $1 and numero = $2`,
    [loteId, numero, decision, decision === "actualizar" ? piezaId : null],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "lote_importacion",
    registroId: loteId,
    operacion: "decidir",
    loteId,
    anterior: { fila: numero, decision: fila.decision },
    nuevo: { fila: numero, decision, piezaId: decision === "actualizar" ? piezaId : null },
  });
}

// ---------------------------------------------------------------- aprobar o cancelar (RF-36)

/** El permiso que aprueba según la regla configurada (RF-58); sin aprobación obligatoria, basta con poder cargar. */
export async function permisoParaAplicar(tx: Pick<Tx, "query">) {
  const { rows } = await tx.query<{ requiere: boolean; permiso: string }>(
    `select requiere_aprobacion as requiere, permiso_aprobacion as permiso from regla_importacion`,
  );
  return rows[0]?.requiere === false ? "importacion:crear" : (rows[0]?.permiso ?? "importacion:aprobar");
}

export async function aprobarLote(tx: Tx, loteId: string, principal: Principal) {
  const lote = await bloquearLote(tx, loteId);
  const permiso = await permisoParaAplicar(tx);
  if (!principal.permisos.has(permiso as Permiso))
    throw new ErrorDeNegocio(403, "No tienes el permiso que aprueba las cargas según la regla configurada");
  if (lote.estado !== "listo")
    throw new ErrorDeNegocio(
      409,
      lote.estado === "mapeo" ? "Primero procesa el lote" : "El lote ya no se puede aprobar",
    );
  const { rows } = await tx.query<{ n: number }>(
    `select count(*)::int as n from fila_importacion
      where lote_id = $1 and clase in ('duplicado', 'conflicto') and decision is null`,
    [loteId],
  );
  if (rows[0]!.n)
    throw new ErrorDeNegocio(
      409,
      `Faltan decidir ${rows[0]!.n} filas (posibles duplicados o conflictos): ninguna pieza se fusiona sin una decisión`,
    );
  await tx.query(
    `update lote_importacion set estado = 'aplicando', aprobado_por = $2, aprobado_en = now() where id = $1`,
    [loteId, principal.usuarioId],
  );
  await registrarAuditoria(tx, {
    usuarioId: principal.usuarioId,
    entidad: "lote_importacion",
    registroId: loteId,
    operacion: "aprobar",
    loteId,
    anterior: { estado: "listo" },
    nuevo: { estado: "aplicando" },
  });
}

/** Cancelar no toca ninguna pieza (RF-36). Un lote que ya empezó a aplicarse no se cancela: sus piezas ya cambiaron. */
export async function cancelarLote(tx: Tx, loteId: string, autorId: string) {
  const lote = await bloquearLote(tx, loteId);
  if (lote.estado !== "mapeo" && lote.estado !== "listo")
    throw new ErrorDeNegocio(409, "El lote ya se aprobó o se canceló: no se puede cancelar");
  await tx.query(
    `update lote_importacion set estado = 'cancelado', cancelado_por = $2, terminado_en = now() where id = $1`,
    [loteId, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "lote_importacion",
    registroId: loteId,
    operacion: "cancelar",
    loteId,
    anterior: { estado: lote.estado },
    nuevo: { estado: "cancelado" },
  });
}

// ---------------------------------------------------------------- aplicar por bloques

export async function avance(loteId: string, ocupado = false) {
  const { rows } = await pool.query<{ estado: string; aplicadas: number; porAplicar: number }>(
    `select l.estado,
            (select count(*)::int from fila_importacion f where f.lote_id = l.id and f.aplicada) as aplicadas,
            (select count(*)::int from fila_importacion f
              where f.lote_id = l.id and not f.aplicada and f.clase <> 'rechazada') as "porAplicar"
       from lote_importacion l where l.id = $1`,
    [loteId],
  );
  if (!rows[0]) throw new ErrorDeNegocio(404, "El lote no existe");
  return { ...rows[0], ocupado } as { estado: "aplicando"; aplicadas: number; porAplicar: number; ocupado: boolean };
}

/**
 * Aplica bloques durante unos segundos y devuelve el avance. Si otra llamada tiene el lease, no hace nada
 * (`ocupado`). Si el lease venció (la instancia murió a mitad de camino), lo toma y sigue: así se retoma un lote
 * cortado cuando alguien lo vuelve a abrir (guía §4).
 */
export async function aplicarBloques(loteId: string, autorId: string) {
  const dueno = randomUUID();
  const { rows } = await pool.query<{ nombre_archivo: string; procesado_en: Date }>(
    `update lote_importacion set lease_hasta = now() + make_interval(secs => $3), lease_dueno = $2
      where id = $1 and estado = 'aplicando' and (lease_hasta is null or lease_hasta < now())
      returning nombre_archivo, procesado_en`,
    [loteId, dueno, LEASE_S],
  );
  const lote = rows[0];
  if (!lote) return avance(loteId, true);
  const inicio = Date.now();
  try {
    while (Date.now() - inicio < PRESUPUESTO_MS) {
      const bloque = await transaccion((tx) => aplicarBloque(tx, loteId, dueno, lote, autorId));
      // Otra llamada tomó el lote (el lease de esta venció): sigue esa; esta solo informa el avance.
      if (bloque === "sin lease") return avance(loteId, true);
      if (bloque === "terminado") {
        await transaccion((tx) => terminar(tx, loteId, autorId));
        break;
      }
    }
  } finally {
    await pool.query(
      `update lote_importacion set lease_hasta = null, lease_dueno = null where id = $1 and lease_dueno = $2`,
      [loteId, dueno],
    );
  }
  return avance(loteId);
}

interface FilaPorAplicar {
  numero: number;
  datos: DatosFila;
  origen: [string, string][];
  clase: string;
  pieza_id: number | null;
  decision: "crear" | "actualizar" | "descartar" | null;
  decision_pieza_id: number | null;
}

/** Un bloque de filas en una transacción. «terminado» si ya no quedaban filas. */
async function aplicarBloque(
  tx: Tx,
  loteId: string,
  dueno: string,
  lote: { nombre_archivo: string; procesado_en: Date },
  autorId: string,
): Promise<"aplicado" | "terminado" | "sin lease"> {
  // Renueva el lease; si otro lo tomó (porque este venció), se detiene sin escribir nada.
  const { rowCount } = await tx.query(
    `update lote_importacion set lease_hasta = now() + make_interval(secs => $3) where id = $1 and lease_dueno = $2`,
    [loteId, dueno, LEASE_S],
  );
  if (!rowCount) return "sin lease";
  const { rows } = await tx.query<FilaPorAplicar>(
    `select numero, datos, origen, clase, pieza_id::int, decision, decision_pieza_id::int
       from fila_importacion
      where lote_id = $1 and not aplicada and clase <> 'rechazada'
      order by numero limit $2`,
    [loteId, BLOQUE],
  );
  if (!rows.length) return "terminado";
  // Los campos con tesauro, una vez por bloque: al actualizar, sus términos se suman a los que ya tiene la pieza.
  const { rows: campos } = await tx.query<{ id: number; clave: string }>(
    `select id::int, clave from campo_ficha where tipo = 'termino'`,
  );
  const camposTermino = new Map(campos.map((c) => [c.clave, c.id]));
  for (const fila of rows) {
    await tx.query("savepoint fila");
    let resultado: { resultado: string; piezaId: number | null; observacion?: Observacion };
    try {
      resultado = await aplicarFila(tx, loteId, lote, fila, camposTermino, autorId);
      await tx.query("release savepoint fila");
    } catch (e) {
      await tx.query("rollback to savepoint fila");
      if (!(e instanceof ErrorDeNegocio))
        console.error(
          JSON.stringify({ nivel: "error", msg: "fila de importación", loteId, fila: fila.numero, err: String(e) }),
        );
      const mensaje = e instanceof ErrorDeNegocio ? e.message : "Error interno al aplicar la fila";
      resultado = { resultado: "error", piezaId: null, observacion: { campo: "Aplicación", mensaje } };
    }
    await tx.query(
      `update fila_importacion
          set aplicada = true, resultado = $3, resultado_pieza_id = $4,
              observaciones = observaciones || coalesce($5::jsonb, '[]')
        where lote_id = $1 and numero = $2`,
      [
        loteId,
        fila.numero,
        resultado.resultado,
        resultado.piezaId,
        resultado.observacion ? JSON.stringify([resultado.observacion]) : null,
      ],
    );
  }
  return "aplicado";
}

async function aplicarFila(
  tx: Tx,
  loteId: string,
  lote: { nombre_archivo: string; procesado_en: Date },
  fila: FilaPorAplicar,
  camposTermino: Map<string, number>,
  autorId: string,
): Promise<{ resultado: string; piezaId: number | null; observacion?: Observacion }> {
  const accion = fila.decision ?? (fila.clase === "nueva" ? "crear" : "actualizar");
  if (accion === "descartar") return { resultado: "descartada", piezaId: null };
  const d = fila.datos;
  const importada = {
    loteId,
    archivo: lote.nombre_archivo,
    fila: fila.numero,
    origen: fila.origen,
    historicos: d.historicos,
  };

  if (accion === "crear") {
    const id = await crearPieza(
      tx,
      PiezaNueva.parse({
        denominacion: d.denominacion,
        identificadores: d.identificadores.map(({ tipoId, valor }) => ({ tipoId, valor })),
        coleccionId: d.coleccionId,
        ...(d.regimenId !== null && { regimenId: d.regimenId }),
        estadoId: d.estadoId,
        ubicacionId: d.ubicacionId,
        valores: d.valores,
      }),
      autorId,
      { loteId },
    );
    await completarImportada(tx, id, importada, autorId);
    return { resultado: "creada", piezaId: id };
  }

  const piezaId = fila.decision_pieza_id ?? fila.pieza_id!;
  const { rows } = await tx.query<{ modificado_en: Date; baja: boolean; regimen_id: number | null }>(
    `select modificado_en, baja_en is not null as baja, regimen_id::int from pieza where id = $1 for update`,
    [piezaId],
  );
  const pieza = rows[0];
  // Guía §4: si la pieza cambió después de armar el lote, la fila no se aplica: se vería distinta de lo previsualizado.
  const conflicto = (mensaje: string) => ({
    resultado: "conflicto",
    piezaId,
    observacion: { campo: "Aplicación", mensaje },
  });
  if (!pieza || pieza.baja) return conflicto("La pieza ya no existe o se dio de baja después de procesar el lote");
  if (pieza.modificado_en > lote.procesado_en)
    return conflicto("La pieza cambió después de procesar el lote: revísala a mano o vuelve a cargar la fila");

  // Lo que trae la fila se agrega; lo vacío no borra nada. Los términos se suman a los que ya tiene la pieza.
  const actuales = await leerTerminosAsignados(tx, piezaId);
  const valores = Object.fromEntries(
    Object.entries(d.valores).map(([clave, v]) => {
      const campoId = camposTermino.get(clave);
      return [clave, campoId && Array.isArray(v) ? [...new Set([...(actuales.get(campoId) ?? []), ...v])] : v];
    }),
  );
  await cambiarPieza(
    tx,
    piezaId,
    {
      ...(d.denominacion && { denominacion: d.denominacion }),
      ...(d.coleccionId !== null && { coleccionId: d.coleccionId }),
      ...(d.regimenId !== null && { regimenId: d.regimenId }),
      ...(d.ubicacionId !== null && { ubicacionId: d.ubicacionId }),
      valores,
    },
    autorId,
    { loteId },
  );
  for (const { tipoId, valor, normalizado } of d.identificadores) {
    const { rowCount } = await tx.query(
      `select 1 from identificador where pieza_id = $1 and tipo_id = $2 and valor_normalizado = $3`,
      [piezaId, tipoId, normalizado],
    );
    if (!rowCount) await insertarIdentificador(tx, piezaId, d.regimenId ?? pieza.regimen_id, { tipoId, valor }, loteId);
  }
  await completarImportada(tx, piezaId, importada, autorId);
  return { resultado: "actualizada", piezaId };
}

/** Sin filas por aplicar: el lote queda aplicado, con los resultados en la bitácora (RF-39). */
async function terminar(tx: Tx, loteId: string, autorId: string) {
  const { rows } = await tx.query<{ resultado: string; n: number }>(
    `select resultado, count(*)::int as n from fila_importacion where lote_id = $1 and aplicada group by resultado`,
    [loteId],
  );
  const resultados = Object.fromEntries(rows.map((r) => [r.resultado, r.n]));
  const conteos = {
    ...(await contar(tx, loteId)),
    ...Object.fromEntries(Object.entries(resultados).map(([k, v]) => [`resultado_${k}`, v])),
  };
  const { rowCount } = await tx.query(
    `update lote_importacion set estado = 'aplicado', terminado_en = now(), conteos = $2 where id = $1 and estado = 'aplicando'`,
    [loteId, conteos],
  );
  if (rowCount)
    await registrarAuditoria(tx, {
      usuarioId: autorId,
      entidad: "lote_importacion",
      registroId: loteId,
      operacion: "editar",
      loteId,
      anterior: { estado: "aplicando" },
      nuevo: { estado: "aplicado", resultados },
    });
}
