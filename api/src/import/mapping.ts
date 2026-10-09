// Plantilla de mapeo (RF-29) del inventario del MATP. En el producto la arma el usuario del museo;
// en el lab es fija. Lo que no está aquí va a source_data (RF-37): no se pierde ningún valor.
import { normalizeCode, normalizeLabel } from "../lib/normalize.js";

type Target =
  | { identifier: string; uniq?: boolean; reconcile?: boolean; split?: RegExp }
  | { collection: true }
  | { field: string; core?: "title" | "description"; thesaurus?: boolean };

// Claves = encabezado normalizado (sin tildes, minúsculas, espacios simples).
export const MATP_MAPPING: Record<string, Target> = {
  "n° inventario matp (i)": { identifier: "I", uniq: true, reconcile: true },
  "codigo de la coleccion": { identifier: "COL" },
  "n° inscripcion registro nacional": { identifier: "RN" },
  "codigo de propietario (rn*)": { identifier: "RNP" },
  "codigo pucp": { identifier: "PUCP", uniq: true, reconcile: true },
  "otros codigos": { identifier: "OTRO", split: /\s*\/\s*|\n/ },
  "nombre de la coleccion": { collection: true },
  "titulo / denominacion": { field: "denominacion", core: "title" },
  "descripcion del bien": { field: "descripcion_bien", core: "description" },
  "descripcion": { field: "descripcion" },
  "descripcion de decoracion": { field: "descripcion_decoracion" },
  "tipo de bien": { field: "tipo_bien", thesaurus: true },
  "material": { field: "material" },
  "procedencia (ciudad, pais, continente)": { field: "procedencia" },
  "epoca / ano": { field: "epoca" },
  "autor / atribuido / firmado": { field: "autor" },
  "tecnica de manufactura": { field: "tecnica_manufactura" },
  "tecnica de acabado": { field: "tecnica_acabado" },
  "tecnica de decoracion": { field: "tecnica_decoracion" },
  "forma de adquisicion": { field: "forma_adquisicion" },
  "estado de conservacion (bueno, regular, malo)": { field: "estado_conservacion" },
  // Campos que el lab trata como ocultos para el rol consulta (RF-57): propietario y ubicación
  // hacen las veces de valorización / condiciones de comodato, que el Excel no trae.
  "nombre de propietario": { field: "propietario" },
  "direccion de propietario": { field: "direccion_propietario" },
  "ubicacion en inmueble": { field: "ubicacion" },
  "observaciones": { field: "observaciones" },
};

// Campos visibles que forman el texto a embeber (E3). Nunca incluye los ocultos.
export const EMBED_FIELDS = ["denominacion", "tipo_bien", "material", "tecnica_manufactura", "tecnica_acabado", "tecnica_decoracion", "descripcion_bien", "procedencia", "epoca"];
export const DEFAULT_HIDDEN_FOR_CONSULTA = ["propietario", "direccion_propietario", "ubicacion", "observaciones"];

export interface StagedRow {
  row: number;
  ids: { type: string; orig: string; norm: string; uniq: boolean; reconcile: boolean }[];
  collection: string | null;
  title: string | null;
  description: string | null;
  term: string | null;
  fields: Record<string, unknown>;
  source: Record<string, unknown>;
  errors: string[];
}

const cellValue = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

export function compileMapping(header: unknown[]) {
  return header.map((h) => {
    const key = normalizeLabel(String(h ?? ""));
    return { header: String(h ?? "").trim(), target: MATP_MAPPING[key] };
  });
}

export function mapRow(cols: ReturnType<typeof compileMapping>, row: unknown[], rowNum: number): StagedRow | null {
  const out: StagedRow = { row: rowNum, ids: [], collection: null, title: null, description: null, term: null, fields: {}, source: {}, errors: [] };
  let any = false;
  cols.forEach(({ header, target }, i) => {
    const raw = row[i];
    if (raw === null || raw === undefined || String(raw).trim() === "") return;
    any = true;
    const v = cellValue(raw);
    if (!target) {
      out.source[header || `col_${i}`] = v;
      return;
    }
    if ("identifier" in target) {
      // Celdas con varios códigos o texto extra en otra línea: cada parte con dígitos es un identificador.
      const parts = target.split ? String(v).split(target.split) : String(v).split("\n").slice(0, 1);
      for (const part of parts) {
        const orig = part.trim();
        if (!orig || !/\d/.test(orig)) continue;
        out.ids.push({ type: target.identifier, orig, norm: normalizeCode(orig), uniq: !!target.uniq, reconcile: !!target.reconcile });
      }
      // Texto que acompaña al código en la misma celda: se conserva completo en source_data.
      if (String(v).includes("\n") || target.split) out.source[header] = v;
    } else if ("collection" in target) {
      out.collection = String(v).trim();
    } else {
      out.fields[target.field] = v;
      if (target.core === "title") out.title = String(v);
      if (target.core === "description") out.description = String(v);
      if (target.thesaurus) out.term = String(v);
    }
  });
  if (!any) return null;
  if (!out.ids.some((x) => x.type === "I")) out.errors.push("sin código I: se carga como pendiente de asignación (RF-06)");
  return out;
}
