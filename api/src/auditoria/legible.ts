// Componente `auditoria`: los cambios de una pieza como se leen (RNF-11). El registro guarda lo que se escribió (ids,
// claves de campo, JSON); aquí cada id se cambia por su nombre: la colección por su ruta, el término por su etiqueta,
// el campo por la etiqueta de la ficha. Solo lee, y en pocas consultas para todos los registros a la vez.
import { ETIQUETAS_REVISION, type LineaLegible, type RegistroAuditoria } from "@matp/esquemas";
import type { z } from "zod";
import { pool } from "../compartido/db";

type Registro = z.infer<typeof RegistroAuditoria>;
type Linea = z.infer<typeof LineaLegible>;
type Objeto = Record<string, unknown>;

/** Las etiquetas de las claves de primer nivel de un registro de pieza. */
const ETIQUETAS: Record<string, string> = {
  denominacion: "Denominación",
  coleccionId: "Colección",
  ubicacionId: "Ubicación",
  regimenId: "Régimen de tenencia",
  condicionesUso: "Condiciones de uso",
  estado: "Estado",
  estadoId: "Estado",
  revision: "Curación",
  identificadores: "Identificadores",
  identificador: "Identificador",
  foto: "Fotografía",
  documento: "Documento",
  fotoPrincipal: "Foto principal",
  ordenFotos: "Orden de las fotos",
  origen: "Importada de",
  historicos: "Valores históricos sin normalizar",
  campo: "Campo",
  termino: "Término",
  valorOriginal: "Valor original",
  motivo: "Motivo",
};
/** Claves que no dicen nada a quien lee (ya están en otra línea). */
const OMITIDAS = new Set(["terminoId", "id", "clave"]);
/** Las propiedades de una foto o un documento. */
const DE_ADJUNTO: Record<string, string> = {
  nombreArchivo: "archivo",
  descripcion: "descripción",
  fecha: "fecha",
  principal: "principal",
  retirado: "retirado",
  tipoId: "tipo",
};

const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);
const numeros = (v: unknown): number[] =>
  (Array.isArray(v) ? v : [v]).filter((x): x is number => typeof x === "number" && Number.isFinite(x));

/** Un nombre para una clave que no está en la lista: «fechaIngreso» → «Fecha ingreso». */
const humano = (clave: string) => {
  const s = clave.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
};

/** Los nombres que hacen falta para traducir los registros, en una consulta por tabla. */
async function diccionarios(registros: Registro[]) {
  // Los campos primero: de `valores` solo se buscan en las listas los de campos de diccionario.
  const campos = await pool.query<{ id: number; clave: string; etiqueta: string; tipo: string }>(
    `select id::int, clave, etiqueta, tipo from campo_ficha`,
  );
  const deDiccionario = new Set(campos.rows.filter((c) => c.tipo === "diccionario").map((c) => c.clave));
  const ids = { coleccion: new Set<number>(), ubicacion: new Set<number>(), termino: new Set<number>() };
  const adjuntos = new Set<number>();
  const valoresDicc = new Set<number>();
  for (const r of registros)
    for (const lado of [r.anterior, r.nuevo]) {
      if (!lado) continue;
      numeros(lado.coleccionId).forEach((n) => ids.coleccion.add(n));
      numeros(lado.ubicacionId).forEach((n) => ids.ubicacion.add(n));
      numeros(lado.fotoPrincipal).forEach((n) => adjuntos.add(n));
      numeros(lado.ordenFotos).forEach((n) => adjuntos.add(n));
      for (const k of ["foto", "documento"]) {
        const a = lado[k];
        if (esObjeto(a)) {
          numeros(a.id).forEach((n) => adjuntos.add(n));
          numeros(a.tipoId).forEach((n) => valoresDicc.add(n));
        }
      }
      if (esObjeto(lado.terminos))
        for (const v of Object.values(lado.terminos)) numeros(v).forEach((n) => ids.termino.add(n));
      if (esObjeto(lado.valores))
        for (const [clave, v] of Object.entries(lado.valores))
          if (deDiccionario.has(clave)) numeros(v).forEach((n) => valoresDicc.add(n));
      numeros(lado.estadoId).forEach((n) => valoresDicc.add(n));
    }
  const lista = (s: Set<number>) => [...s];
  const [colecciones, ubicaciones, regimenes, terminos, tipos, valores, archivos] = await Promise.all([
    pool.query<{ id: number; nombre: string }>(
      `select id::int, public.matp_ruta_coleccion(id) as nombre from unnest($1::bigint[]) as id`,
      [lista(ids.coleccion)],
    ),
    pool.query<{ id: number; nombre: string }>(
      `select id::int, public.matp_ruta_ubicacion(id) as nombre from unnest($1::bigint[]) as id`,
      [lista(ids.ubicacion)],
    ),
    pool.query<{ id: number; nombre: string }>(`select id::int, nombre from regimen_tenencia`),
    pool.query<{ id: number; nombre: string }>(`select id::int, etiqueta as nombre from termino where id = any($1)`, [
      lista(ids.termino),
    ]),
    pool.query<{ id: number; nombre: string }>(`select id::int, nombre from tipo_identificador`),
    pool.query<{ id: number; nombre: string }>(
      `select id::int, etiqueta as nombre from valor_diccionario where id = any($1)`,
      [lista(valoresDicc)],
    ),
    pool.query<{ id: number; nombre: string }>(
      `select id::int, nombre_archivo as nombre from adjunto where id = any($1)`,
      [lista(adjuntos)],
    ),
  ]);
  const mapa = (rows: { id: number; nombre: string | null }[]) => new Map(rows.map((r) => [r.id, r.nombre]));
  return {
    campoPorClave: new Map(campos.rows.map((c) => [c.clave, c])),
    campoPorId: new Map(campos.rows.map((c) => [String(c.id), c])),
    coleccion: mapa(colecciones.rows),
    ubicacion: mapa(ubicaciones.rows),
    regimen: mapa(regimenes.rows),
    termino: mapa(terminos.rows),
    tipoIdentificador: mapa(tipos.rows),
    valor: mapa(valores.rows),
    adjunto: mapa(archivos.rows),
  };
}

type Nombres = Awaited<ReturnType<typeof diccionarios>>;

/** Un valor suelto como texto: sí/no, listas separadas por comas, objetos como «clave: valor». */
function texto(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (Array.isArray(v)) return v.length ? v.map((x) => texto(x) ?? "—").join(", ") : null;
  if (esObjeto(v))
    return (
      Object.entries(v)
        .filter(([k]) => !OMITIDAS.has(k))
        .map(([k, x]) => `${humano(k)}: ${texto(x) ?? "—"}`)
        .join("; ") || null
    );
  return String(v);
}

/** El valor de un campo de la ficha según su tipo: la etiqueta del valor de la lista, sí/no, el texto. */
function valorDeCampo(v: unknown, tipo: string | undefined, n: Nombres) {
  if (tipo === "diccionario" && typeof v === "number") return n.valor.get(v) ?? `(valor ${v})`;
  return texto(v);
}

const nombreDe = (mapa: Map<number, string | null>, v: unknown, que: string) =>
  typeof v === "number" ? (mapa.get(v) ?? `(${que} ${v})`) : texto(v);

/** Una foto o un documento: el archivo y lo que cambió de él. */
function adjunto(v: unknown, n: Nombres) {
  if (!esObjeto(v)) return texto(v);
  const archivo = typeof v.nombreArchivo === "string" ? v.nombreArchivo : nombreDe(n.adjunto, v.id, "archivo");
  if (v.retirado === true) return `${archivo ?? "archivo"} (retirado)`;
  const detalles = Object.entries(v)
    .filter(([k]) => k in DE_ADJUNTO && k !== "nombreArchivo")
    .map(([k, x]) => `${DE_ADJUNTO[k]}: ${k === "tipoId" ? nombreDe(n.valor, x, "tipo") : (texto(x) ?? "—")}`);
  return [archivo, ...detalles].filter(Boolean).join("; ") || null;
}

/** El valor de una clave de primer nivel, ya con nombres. */
function valorDe(clave: string, v: unknown, n: Nombres): string | null {
  switch (clave) {
    case "coleccionId":
      return nombreDe(n.coleccion, v, "colección");
    case "ubicacionId":
      return nombreDe(n.ubicacion, v, "ubicación");
    case "regimenId":
      return nombreDe(n.regimen, v, "régimen");
    case "estadoId":
      return nombreDe(n.valor, v, "estado");
    case "revision":
      return typeof v === "string" ? (ETIQUETAS_REVISION[v as keyof typeof ETIQUETAS_REVISION] ?? v) : texto(v);
    case "identificadores":
      return Array.isArray(v) && v.length
        ? v
            .filter(esObjeto)
            .map(
              (i) => `${nombreDe(n.tipoIdentificador, i.tipoId, "tipo") ?? "Identificador"}: ${texto(i.valor) ?? "—"}`,
            )
            .join("; ")
        : null;
    case "identificador":
      return esObjeto(v)
        ? `${typeof v.tipoId === "number" ? `${nombreDe(n.tipoIdentificador, v.tipoId, "tipo")}: ` : ""}${texto(v.valor) ?? "—"}`
        : texto(v);
    case "foto":
    case "documento":
      return adjunto(v, n);
    case "fotoPrincipal":
      return nombreDe(n.adjunto, v, "foto");
    case "ordenFotos":
      return Array.isArray(v) ? v.map((x) => nombreDe(n.adjunto, x, "foto") ?? "—").join(" → ") : texto(v);
    case "origen":
      return esObjeto(v) ? `${texto(v.archivo) ?? "archivo"}, fila ${texto(v.fila) ?? "—"}` : texto(v);
    default:
      return texto(v);
  }
}

/** Las líneas de un registro de pieza: una por dato que cambió, con su nombre, antes y después. */
function lineas(r: Registro, n: Nombres): Linea[] {
  const a = r.anterior ?? {};
  const b = r.nuevo ?? {};
  const salida: Linea[] = [];
  const agregar = (campo: string, anterior: string | null, nuevo: string | null) => {
    if (anterior !== nuevo) salida.push({ campo, anterior, nuevo });
  };
  for (const clave of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
    if (OMITIDAS.has(clave)) continue;
    // Los campos de la ficha: uno por línea, con su etiqueta.
    if (clave === "valores") {
      const va = esObjeto(a.valores) ? a.valores : {};
      const vb = esObjeto(b.valores) ? b.valores : {};
      for (const c of [...new Set([...Object.keys(va), ...Object.keys(vb)])]) {
        const campo = n.campoPorClave.get(c);
        agregar(campo?.etiqueta ?? humano(c), valorDeCampo(va[c], campo?.tipo, n), valorDeCampo(vb[c], campo?.tipo, n));
      }
      continue;
    }
    // Los términos de tesauro: por campo, con sus etiquetas.
    if (clave === "terminos") {
      const ta = esObjeto(a.terminos) ? a.terminos : {};
      const tb = esObjeto(b.terminos) ? b.terminos : {};
      const etiquetas = (v: unknown) =>
        numeros(v)
          .map((id) => n.termino.get(id) ?? `(término ${id})`)
          .join(", ") || null;
      for (const id of [...new Set([...Object.keys(ta), ...Object.keys(tb)])])
        agregar(n.campoPorId.get(id)?.etiqueta ?? `Campo ${id}`, etiquetas(ta[id]), etiquetas(tb[id]));
      continue;
    }
    agregar(ETIQUETAS[clave] ?? humano(clave), valorDe(clave, a[clave], n), valorDe(clave, b[clave], n));
  }
  return salida;
}

/** Los registros con sus cambios legibles; los que no son de una pieza quedan con `legible: null`. */
export async function conLegible(registros: Registro[]): Promise<Registro[]> {
  const dePieza = registros.filter((r) => r.entidad === "pieza");
  if (!dePieza.length) return registros;
  const n = await diccionarios(dePieza);
  return registros.map((r) => (r.entidad === "pieza" ? { ...r, legible: lineas(r, n) } : r));
}
