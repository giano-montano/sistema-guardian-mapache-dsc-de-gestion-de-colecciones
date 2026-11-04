// Componente `adjuntos`: fotografías (RF-10) y documentos (RF-11) de una pieza, y el logo de la institución (RF-59).
// La API arma la clave de cada objeto a partir de la pieza (guía §1), firma la subida y, cuando el navegador confirma,
// registra la referencia con su auditoría (D-17). Retirar es una baja lógica: el objeto queda en el bucket (D-14).
// Los cambios se auditan en la pieza, para que su historial muestre también sus fotos y documentos (RNF-11).
import { randomUUID } from "node:crypto";
import {
  type AdjuntoCambios,
  type AdjuntoNuevo,
  type LogoNuevo,
  type SubidaLogo,
  type SubidaPedida,
  TIPOS_ADJUNTO,
} from "@matp/esquemas";
import type { z } from "zod";
import { diferencias, registrarAuditoria } from "../auditoria/registrar";
import { config } from "../config";
import { esViolacionDeUnicidad, type Tx } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";
import { bloquearActiva, marcarModificada } from "../piezas/bloqueo";
import { firmador } from "../compartido/medios";

type Clase = "foto" | "documento";

const CARPETA: Record<Clase, string> = { foto: "fotos", documento: "documentos" };
const DICCIONARIO: Record<Clase, string> = { foto: "tipo_vista", documento: "tipo_documento" };
const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
/** La miniatura la genera el navegador (guía §1: nada de CPU pesada en la API): una WebP chica. */
const MAX_BYTES_MINIATURA = 1_000_000;
const SUFIJO_MINIATURA = ".min.webp";

function validarTamano(bytes: number) {
  if (bytes > config.medios.maxBytes)
    throw new ErrorDeNegocio(
      422,
      `El archivo pesa más de ${config.medios.maxBytes / 1_000_000} MB, el máximo permitido`,
    );
}

// ---------------------------------------------------------------- subida y registro (RF-10, RF-11)

/**
 * Firma la subida directa al bucket. No escribe en la BD (por eso no bloquea la pieza): un objeto subido y no
 * confirmado se acepta (guía §4).
 */
export async function pedirSubida(bd: Pick<Tx, "query">, piezaId: number, datos: z.infer<typeof SubidaPedida>) {
  const { rows } = await bd.query<{ baja: boolean }>(`select baja_en is not null as baja from pieza where id = $1`, [
    piezaId,
  ]);
  if (!rows[0]) throw new ErrorDeNegocio(404, "La pieza no existe");
  if (rows[0].baja) throw new ErrorDeNegocio(409, "La pieza está dada de baja: restáurala para editarla");
  validarTamano(datos.bytes);
  if (datos.bytesMiniatura !== undefined && datos.bytesMiniatura > MAX_BYTES_MINIATURA)
    throw new ErrorDeNegocio(422, "La miniatura es demasiado grande");
  const firmar = firmador();
  const clave = `p/${piezaId}/${CARPETA[datos.clase]}/${randomUUID()}.${EXTENSION[datos.tipoContenido]}`;
  const subida = await firmar.subida(clave, datos.tipoContenido, datos.bytes);
  const miniatura =
    datos.bytesMiniatura === undefined
      ? null
      : await firmar.subida(clave + SUFIJO_MINIATURA, "image/webp", datos.bytesMiniatura);
  return { ...subida, miniatura };
}

const CLAVE = /^p\/(\d+)\/(fotos|documentos)\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

/** El tipo de vista o de documento tiene que ser un valor activo de su diccionario. */
async function validarTipo(tx: Tx, clase: Clase, tipoId: number | null, actual?: number | null) {
  if (tipoId === null || tipoId === actual) return;
  const { rows } = await tx.query<{ activo: boolean; etiqueta: string }>(
    `select v.activo, v.etiqueta from valor_diccionario v join diccionario d on d.id = v.diccionario_id
      where v.id = $1 and d.clave = $2`,
    [tipoId, DICCIONARIO[clase]],
  );
  const nombre = clase === "foto" ? "tipo de vista" : "tipo de documento";
  if (!rows[0]) throw new ErrorDeNegocio(422, `Elige un ${nombre} de la lista`);
  if (!rows[0].activo) throw new ErrorDeNegocio(422, `«${rows[0].etiqueta}» está inactivo: elige otro ${nombre}`);
}

/** Registra la referencia de un archivo ya subido. La primera foto de la pieza queda como principal. */
export async function registrarAdjunto(tx: Tx, piezaId: number, datos: z.infer<typeof AdjuntoNuevo>, autorId: string) {
  await bloquearActiva(tx, piezaId);
  const m = CLAVE.exec(datos.clave);
  if (!m || Number(m[1]) !== piezaId || m[2] !== CARPETA[datos.clase])
    throw new ErrorDeNegocio(422, "La clave del archivo no corresponde a esta pieza: vuelve a subirlo");
  // El tipo tiene que ser el que se firmó al pedir la subida: la extensión de la clave sale de él.
  if (
    !(TIPOS_ADJUNTO[datos.clase] as readonly string[]).includes(datos.tipoContenido) ||
    EXTENSION[datos.tipoContenido] !== m[3]
  )
    throw new ErrorDeNegocio(422, "El tipo del archivo no coincide con el que se subió: vuelve a subirlo");
  if (datos.conMiniatura && datos.clase !== "foto") throw new ErrorDeNegocio(422, "Solo las fotos llevan miniatura");
  validarTamano(datos.bytes);
  await validarTipo(tx, datos.clase, datos.tipoId);

  const { rows: posicion } = await tx.query<{ orden: number; hay_principal: boolean }>(
    `select coalesce(max(orden) + 1, 0)::int as orden, bool_or(principal) is true as hay_principal
       from adjunto where pieza_id = $1 and clase = $2 and retirado_en is null`,
    [piezaId, datos.clase],
  );
  const principal = datos.clase === "foto" && !posicion[0]!.hay_principal;
  let id: number;
  try {
    const { rows } = await tx.query<{ id: number }>(
      `insert into adjunto (pieza_id, clase, clave, clave_miniatura, nombre_archivo, tipo_contenido, bytes, tipo_id,
                            fecha, descripcion, orden, principal, subido_por)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id::int`,
      [
        piezaId,
        datos.clase,
        datos.clave,
        datos.conMiniatura ? datos.clave + SUFIJO_MINIATURA : null,
        datos.nombreArchivo,
        datos.tipoContenido,
        datos.bytes,
        datos.tipoId,
        datos.fecha,
        datos.descripcion || null,
        posicion[0]!.orden,
        principal,
        autorId,
      ],
    );
    id = rows[0]!.id;
  } catch (e) {
    if (esViolacionDeUnicidad(e)) throw new ErrorDeNegocio(409, "Ese archivo ya está registrado");
    throw e;
  }
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    nuevo: {
      [datos.clase]: {
        id,
        nombreArchivo: datos.nombreArchivo,
        clave: datos.clave,
        tipoId: datos.tipoId,
        fecha: datos.fecha,
        principal,
      },
    },
  });
  return id;
}

// ---------------------------------------------------------------- metadatos, orden, principal y retiro

interface AdjuntoBloqueado {
  clase: Clase;
  tipoId: number | null;
  fecha: string | null;
  descripcion: string | null;
  principal: boolean;
  nombreArchivo: string;
}

async function bloquearAdjunto(tx: Tx, piezaId: number, adjuntoId: number) {
  await bloquearActiva(tx, piezaId);
  const { rows } = await tx.query<AdjuntoBloqueado>(
    `select clase, tipo_id::int as "tipoId", to_char(fecha, 'YYYY-MM-DD') as fecha, descripcion, principal,
            nombre_archivo as "nombreArchivo"
       from adjunto where id = $1 and pieza_id = $2 and retirado_en is null for update`,
    [adjuntoId, piezaId],
  );
  if (!rows[0]) throw new ErrorDeNegocio(404, "El archivo no existe en esta pieza o ya se retiró");
  return rows[0];
}

export async function cambiarAdjunto(
  tx: Tx,
  piezaId: number,
  adjuntoId: number,
  cambios: z.infer<typeof AdjuntoCambios>,
  autorId: string,
) {
  const actual = await bloquearAdjunto(tx, piezaId, adjuntoId);
  if (actual.clase === "foto" && cambios.fecha) throw new ErrorDeNegocio(422, "Solo los documentos llevan fecha");
  const nuevo = {
    tipoId: cambios.tipoId,
    fecha: cambios.fecha,
    descripcion: cambios.descripcion === undefined ? undefined : cambios.descripcion || null,
  };
  const d = diferencias({ tipoId: actual.tipoId, fecha: actual.fecha, descripcion: actual.descripcion }, nuevo);
  if (!d.cambio) return;
  if (nuevo.tipoId !== undefined) await validarTipo(tx, actual.clase, nuevo.tipoId, actual.tipoId);
  await tx.query(
    `update adjunto
        set tipo_id = case when $2 then $3::bigint else tipo_id end,
            fecha = case when $4 then $5::date else fecha end,
            descripcion = case when $6 then $7 else descripcion end
      where id = $1`,
    [
      adjuntoId,
      "tipoId" in d.nuevo,
      d.nuevo.tipoId ?? null,
      "fecha" in d.nuevo,
      d.nuevo.fecha ?? null,
      "descripcion" in d.nuevo,
      d.nuevo.descripcion ?? null,
    ],
  );
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    anterior: { [actual.clase]: { id: adjuntoId, ...d.anterior } },
    nuevo: { [actual.clase]: { id: adjuntoId, ...d.nuevo } },
  });
}

/** Reordena las fotos (RF-10): llegan todas las vigentes, en el orden nuevo. */
export async function ordenarFotos(tx: Tx, piezaId: number, ids: number[], autorId: string) {
  await bloquearActiva(tx, piezaId);
  const { rows } = await tx.query<{ id: number }>(
    `select id::int from adjunto where pieza_id = $1 and clase = 'foto' and retirado_en is null order by orden, id for update`,
    [piezaId],
  );
  const actuales = rows.map((r) => r.id);
  if (ids.length !== actuales.length || new Set(ids).size !== ids.length || !ids.every((i) => actuales.includes(i)))
    throw new ErrorDeNegocio(409, "La lista de fotos cambió: recarga la ficha y vuelve a ordenarlas");
  if (ids.every((i, n) => i === actuales[n])) return;
  await tx.query(
    `update adjunto a set orden = o.n from unnest($1::bigint[]) with ordinality as o(id, n) where a.id = o.id`,
    [ids],
  );
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    anterior: { ordenFotos: actuales },
    nuevo: { ordenFotos: ids },
  });
}

/** Elige la imagen principal de la pieza (RF-10). */
export async function marcarPrincipal(tx: Tx, piezaId: number, adjuntoId: number, autorId: string) {
  const actual = await bloquearAdjunto(tx, piezaId, adjuntoId);
  if (actual.clase !== "foto") throw new ErrorDeNegocio(422, "Solo una foto puede ser la imagen principal");
  if (actual.principal) return;
  const { rows } = await tx.query<{ id: number }>(
    `update adjunto set principal = false
      where pieza_id = $1 and principal and retirado_en is null returning id::int`,
    [piezaId],
  );
  await tx.query(`update adjunto set principal = true where id = $1`, [adjuntoId]);
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "editar",
    anterior: { fotoPrincipal: rows[0]?.id ?? null },
    nuevo: { fotoPrincipal: adjuntoId },
  });
}

/**
 * Retira un archivo de la pieza, con motivo: deja de mostrarse, pero la referencia y el objeto se conservan. Si era la
 * imagen principal, pasa a serlo la siguiente foto.
 */
export async function retirarAdjunto(tx: Tx, piezaId: number, adjuntoId: number, motivo: string, autorId: string) {
  const actual = await bloquearAdjunto(tx, piezaId, adjuntoId);
  await tx.query(`update adjunto set retirado_en = now(), retirado_motivo = $2, principal = false where id = $1`, [
    adjuntoId,
    motivo,
  ]);
  if (actual.principal)
    await tx.query(
      `update adjunto set principal = true
        where id = (select id from adjunto where pieza_id = $1 and clase = 'foto' and retirado_en is null
                     order by orden, id limit 1)`,
      [piezaId],
    );
  await marcarModificada(tx, piezaId, autorId);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "pieza",
    registroId: piezaId,
    operacion: "baja",
    anterior: { [actual.clase]: { id: adjuntoId, nombreArchivo: actual.nombreArchivo } },
    nuevo: { [actual.clase]: { id: adjuntoId, retirado: true } },
    motivo,
  });
}

// ---------------------------------------------------------------- lectura

interface FilaAdjunto {
  id: number;
  clase: Clase;
  clave: string;
  claveMiniatura: string | null;
  nombreArchivo: string;
  tipoContenido: string;
  bytes: number;
  tipoId: number | null;
  tipo: string | null;
  fecha: string | null;
  descripcion: string | null;
  orden: number;
  principal: boolean;
  subidoPor: string;
  subidoEn: string;
}

/**
 * Los adjuntos vigentes de la pieza, cada uno con su URL de lectura de corta vida (A-03). Sin las fotos o los
 * documentos que el rol no ve (RF-57, guía §4): de esos no se firma nada.
 */
export async function listarAdjuntos(bd: Pick<Tx, "query">, piezaId: number, ocultos: ReadonlySet<string>) {
  const clases = [!ocultos.has("fotos") && "foto", !ocultos.has("documentos") && "documento"].filter(Boolean);
  const { rows } = await bd.query<FilaAdjunto>(
    `select a.id::int, a.clase, a.clave, a.clave_miniatura as "claveMiniatura", a.nombre_archivo as "nombreArchivo",
            a.tipo_contenido as "tipoContenido", a.bytes::int, a.tipo_id::int as "tipoId", v.etiqueta as tipo,
            to_char(a.fecha, 'YYYY-MM-DD') as fecha, a.descripcion, a.orden, a.principal, u.name as "subidoPor",
            a.subido_en as "subidoEn"
       from adjunto a
       join "user" u on u.id = a.subido_por
       left join valor_diccionario v on v.id = a.tipo_id
      where a.pieza_id = $1 and a.retirado_en is null and a.clase = any($2::text[])
      order by a.clase, a.orden, a.id`,
    [piezaId, clases],
  );
  const firmar = rows.length ? firmador() : null;
  const conUrl = await Promise.all(
    rows.map(async ({ clave, claveMiniatura, ...a }) => ({
      ...a,
      url: await firmar!.lectura(clave, a.clase === "documento" ? a.nombreArchivo : undefined),
      urlMiniatura: claveMiniatura ? await firmar!.lectura(claveMiniatura) : null,
    })),
  );
  return {
    vigencia: config.medios.vigenciaLectura,
    fotos: conUrl.filter((a) => a.clase === "foto"),
    documentos: conUrl.filter((a) => a.clase === "documento"),
  };
}

// ---------------------------------------------------------------- logo de la institución (RF-59)

const CLAVE_LOGO = /^institucion\/logo\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export async function pedirSubidaLogo(datos: z.infer<typeof SubidaLogo>) {
  validarTamano(datos.bytes);
  return firmador().subida(
    `institucion/logo/${randomUUID()}.${EXTENSION[datos.tipoContenido]}`,
    datos.tipoContenido,
    datos.bytes,
  );
}

export async function fijarLogo(tx: Tx, { clave }: z.infer<typeof LogoNuevo>, autorId: string) {
  if (!CLAVE_LOGO.test(clave)) throw new ErrorDeNegocio(422, "La clave del logo no es válida: vuelve a subirlo");
  const { rows } = await tx.query<{ logo_clave: string | null }>(`select logo_clave from institucion for update`);
  if (rows[0]!.logo_clave === clave) return;
  await tx.query(`update institucion set logo_clave = $1`, [clave]);
  await registrarAuditoria(tx, {
    usuarioId: autorId,
    entidad: "institucion",
    registroId: "logo",
    operacion: "editar",
    anterior: { logo: rows[0]!.logo_clave },
    nuevo: { logo: clave },
  });
}

export async function leerLogo(bd: Pick<Tx, "query">) {
  const { rows } = await bd.query<{ logo_clave: string | null }>(`select logo_clave from institucion`);
  const clave = rows[0]?.logo_clave;
  return { url: clave ? await firmador().lectura(clave) : null };
}
