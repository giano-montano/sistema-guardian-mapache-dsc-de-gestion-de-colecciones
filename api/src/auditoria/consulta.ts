// Componente `auditoria`: la consulta de la auditoría (RNF-11). Solo lee; escribirla es `registrar.ts`, y la BD
// rechaza cualquier cambio o borrado (trigger de 0006_acceso.sql).
import type { FiltrosAuditoria, ListadoAuditoria, RegistroAuditoria } from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";

type Registro = z.infer<typeof RegistroAuditoria>;

const COLUMNAS = `a.id::int, a.fecha, u.name as usuario, a.entidad, a.registro_id as "registroId", a.operacion,
                  a.valor_anterior as anterior, a.valor_nuevo as nuevo, a.motivo, a.lote_id as "loteId"`;

/** Toda la auditoría, de lo más reciente a lo más antiguo, con los filtros combinados. */
export async function buscarAuditoria(f: z.infer<typeof FiltrosAuditoria>): Promise<z.infer<typeof ListadoAuditoria>> {
  const condiciones: string[] = [];
  const params: unknown[] = [];
  const agregar = (sql: string, valor: unknown) => condiciones.push(sql.replace("$?", `$${params.push(valor)}`));
  if (f.entidad) agregar("a.entidad = $?", f.entidad);
  if (f.registroId) agregar("a.registro_id = $?", f.registroId);
  if (f.usuarioId) agregar("a.usuario_id = $?", f.usuarioId);
  if (f.operacion) agregar("a.operacion = $?", f.operacion);
  // Los días se toman en la hora de Lima: es la del museo, aunque la BD esté en UTC.
  if (f.desde) agregar("a.fecha >= ($?::date)::timestamp at time zone 'America/Lima'", f.desde);
  if (f.hasta) agregar("a.fecha < ($?::date + 1)::timestamp at time zone 'America/Lima'", f.hasta);
  const donde = condiciones.length ? `where ${condiciones.join(" and ")}` : "";
  params.push(f.tamano, (f.pagina - 1) * f.tamano);

  const [{ rows }, conteo] = await Promise.all([
    pool.query<Registro>(
      `select ${COLUMNAS}
         from auditoria a left join "user" u on u.id = a.usuario_id
         ${donde}
        order by a.fecha desc, a.id desc
        limit $${params.length - 1} offset $${params.length}`,
      params,
    ),
    pool.query<{ n: number }>(`select count(*)::int as n from auditoria a ${donde}`, params.slice(0, -2)),
  ]);
  return { pagina: f.pagina, tamano: f.tamano, total: conteo.rows[0]!.n, items: rows };
}

/**
 * El historial de una pieza (RNF-11): sus registros, del más reciente al más antiguo, sin lo que el rol no ve
 * (RF-57). Un registro que solo tocaba algo oculto no se muestra.
 */
export async function historialDePieza(piezaId: number, ocultos: ReadonlySet<string>): Promise<Registro[]> {
  const [{ rows }, campos] = await Promise.all([
    pool.query<Registro>(
      `select ${COLUMNAS}
         from auditoria a left join "user" u on u.id = a.usuario_id
        where a.entidad = 'pieza' and a.registro_id = $1
        order by a.fecha desc, a.id desc`,
      [String(piezaId)],
    ),
    ocultos.size
      ? pool.query<{ id: number; etiqueta: string }>(
          `select id::int, etiqueta from campo_ficha where clave = any($1::text[])`,
          [[...ocultos]],
        )
      : { rows: [] },
  ]);
  if (!ocultos.size) return rows;
  const camposOcultos = {
    ids: new Set(campos.rows.map((c) => String(c.id))),
    etiquetas: new Set(campos.rows.map((c) => c.etiqueta)),
  };
  return rows.flatMap((r) => {
    const anterior = sinOcultos(r.anterior, ocultos, camposOcultos);
    const nuevo = sinOcultos(r.nuevo, ocultos, camposOcultos);
    const vacio = (v: Record<string, unknown> | null) => !v || !Object.keys(v).length;
    if (vacio(anterior) && vacio(nuevo) && !(vacio(r.anterior) && vacio(r.nuevo))) return [];
    return [{ ...r, anterior, nuevo }];
  });
}

/** Qué campo del sistema (o qué adjuntos) delata cada clave de primer nivel de un registro de pieza. */
const CLAVE_DEL_SISTEMA: Record<string, string> = {
  identificadores: "identificadores",
  identificador: "identificadores",
  coleccionId: "coleccion",
  regimenId: "regimen_tenencia",
  condicionesUso: "regimen_tenencia",
  estado: "estado",
  estadoId: "estado",
  ubicacionId: "ubicacion",
  foto: "fotos",
  fotoPrincipal: "fotos",
  ordenFotos: "fotos",
  documento: "documentos",
};

function sinOcultos(
  valor: Record<string, unknown> | null,
  ocultos: ReadonlySet<string>,
  campos: { ids: ReadonlySet<string>; etiquetas: ReadonlySet<string> },
) {
  if (!valor) return valor;
  // La normalización (RF-21) registra el campo por su etiqueta.
  if (typeof valor.campo === "string" && campos.etiquetas.has(valor.campo)) return {};
  const limpio: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(valor)) {
    const delSistema = CLAVE_DEL_SISTEMA[k];
    if (delSistema && ocultos.has(delSistema)) continue;
    if (k === "valores" && v && typeof v === "object")
      limpio[k] = Object.fromEntries(Object.entries(v).filter(([clave]) => !ocultos.has(clave)));
    else if (k === "terminos" && v && typeof v === "object")
      limpio[k] = Object.fromEntries(Object.entries(v).filter(([campoId]) => !campos.ids.has(campoId)));
    else limpio[k] = v;
  }
  return limpio;
}
