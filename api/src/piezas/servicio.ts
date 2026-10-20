// Componente `piezas`: escrituras sobre la ficha (RF-01, RF-02, RF-03, RF-13, RF-14).
//
// PROTOTIPO DE ARQUITECTURA: es el ejemplo de cómo se escribe un componente, no la funcionalidad completa.
// Faltan, entre otras cosas: el resto de los campos de la ficha y su validación contra el catálogo (RF-12,
// RF-54), agregar, corregir o quitar identificadores después de crear la pieza y sus reglas de formato,
// correlativo, inmutabilidad y régimen (RF-03 a RF-05), colección, tenencia, estado, ubicación e historiales
// (RF-07 a RF-09, RF-22 a RF-26) y la curación (RF-40).
//
// El patrón que sí hay que copiar: cada escritura recibe un `Tx`, valida contra la BD dentro de la transacción,
// escribe y llama a `registrarAuditoria` en la misma transacción, con el valor anterior y el nuevo (D-17).
import type { Baja, PiezaCambios, PiezaNueva } from "@matp/esquemas";
import type { z } from "zod";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { normalizarCodigo } from "../compartido/normalizar";
import { registrarAuditoria } from "../auditoria/registrar";
import { ErrorDeNegocio } from "../http/errores";

export async function crearPieza(tx: Tx, datos: z.infer<typeof PiezaNueva>, autorId: string): Promise<number> {
  const valores = datos.descripcion ? { descripcion: datos.descripcion } : {};
  const { rows } = await tx.query<{ id: number }>(
    `insert into pieza (denominacion, valores, creado_por, modificado_por) values ($1, $2, $3, $3) returning id`,
    [datos.denominacion, valores, autorId],
  );
  const id = rows[0]!.id;

  for (const { tipoId, valor } of datos.identificadores) {
    const normalizado = normalizarCodigo(valor);
    if (!normalizado) throw new ErrorDeNegocio(422, `El código «${valor}» no tiene letras ni números`);
    try {
      // `unico` se copia del tipo: el índice parcial identificador_unico_idx hace cumplir RF-04.
      const r = await tx.query(
        `insert into identificador (pieza_id, tipo_id, valor_original, valor_normalizado, unico, fuente)
         select $1, t.id, $3, $4, t.unico, 'manual' from tipo_identificador t where t.id = $2 and t.activo`,
        [id, tipoId, valor, normalizado],
      );
      if (!r.rowCount) throw new ErrorDeNegocio(422, "El tipo de identificador no existe o está inactivo");
    } catch (e) {
      if (esViolacionDeUnicidad(e))
        throw new ErrorDeNegocio(
          409,
          e.constraint === "identificador_pieza_idx"
            ? `El código «${valor}» está repetido en la ficha`
            : `El código «${valor}» ya está asignado a otra pieza`,
        );
      throw e;
    }
  }

  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "crear",
    nuevo: { denominacion: datos.denominacion, valores, identificadores: datos.identificadores },
  });
  return id;
}

export async function cambiarPieza(tx: Tx, id: number, cambios: z.infer<typeof PiezaCambios>, autorId: string) {
  const actual = await bloquearActiva(tx, id);
  const anterior: Record<string, unknown> = {};
  const nuevo: Record<string, unknown> = {};
  if (cambios.denominacion !== undefined && cambios.denominacion !== actual.denominacion) {
    anterior.denominacion = actual.denominacion;
    nuevo.denominacion = cambios.denominacion;
  }
  const descripcionActual = actual.valores.descripcion ?? "";
  if (cambios.descripcion !== undefined && cambios.descripcion !== descripcionActual) {
    anterior.descripcion = descripcionActual;
    nuevo.descripcion = cambios.descripcion;
  }
  if (!Object.keys(nuevo).length) return; // nada cambió: ni escritura ni auditoría

  await tx.query(
    `update pieza
        set denominacion = coalesce($2, denominacion),
            valores = case when $3::text is null then valores else valores || jsonb_build_object('descripcion', $3::text) end,
            modificado_por = $4, modificado_en = now()
      where id = $1`,
    [id, nuevo.denominacion ?? null, nuevo.descripcion ?? null, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "editar",
    anterior,
    nuevo,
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
  const { rows } = await tx.query<{ baja_en: Date | null; baja_motivo: string | null }>(
    `select baja_en, baja_motivo from pieza where id = $1 for update`,
    [id],
  );
  const actual = rows[0];
  if (!actual) throw new ErrorDeNegocio(404, "La pieza no existe");
  if (!actual.baja_en) throw new ErrorDeNegocio(409, "La pieza no está dada de baja");
  await tx.query(
    `update pieza set baja_en = null, baja_motivo = null, modificado_por = $2, modificado_en = now() where id = $1`,
    [id, autorId],
  );
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: id,
    operacion: "restaurar",
    anterior: { bajaEn: actual.baja_en, bajaMotivo: actual.baja_motivo },
    nuevo: { bajaEn: null },
  });
}

/** Lee y bloquea la fila hasta el fin de la transacción. Una pieza dada de baja no se edita. */
async function bloquearActiva(tx: Tx, id: number) {
  const { rows } = await tx.query<{ denominacion: string; valores: { descripcion?: string }; baja_en: Date | null }>(
    `select denominacion, valores, baja_en from pieza where id = $1 for update`,
    [id],
  );
  const pieza = rows[0];
  if (!pieza) throw new ErrorDeNegocio(404, "La pieza no existe");
  if (pieza.baja_en) throw new ErrorDeNegocio(409, "La pieza está dada de baja");
  return pieza;
}
