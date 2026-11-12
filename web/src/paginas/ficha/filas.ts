// Los datos de una ficha como se leen: por grupo, cada campo con su etiqueta y su valor en texto, sin lo que el rol no
// ve (RF-57). Lo usan la ficha y la comparación de dos piezas, para que ambas muestren exactamente lo mismo.
import type { FichaPieza } from "@matp/esquemas";
import type { z } from "zod";
import { type Campo, type ValorCampo, camposEditables, porGrupo } from "@/componentes/CamposFicha";

type Ficha = z.infer<typeof FichaPieza>;

export interface FilaDeFicha {
  clave: string;
  etiqueta: string;
  /** Null: el campo está vacío. */
  valor: string | null;
}
export interface GrupoDeFilas {
  /** Null: los datos generales, que van primero y sin título. */
  grupo: string | null;
  filas: FilaDeFicha[];
}

export function filasDeFicha(
  ficha: Ficha,
  campos: Campo[],
  /** La etiqueta de cada valor de diccionario, por id. Sin cargar todavía, se muestra «…». */
  etiquetas: Map<number, string> | undefined,
  ve: (clave: string) => boolean,
): GrupoDeFilas[] {
  const valores = ficha.valores as Record<string, ValorCampo>;
  const texto = (c: Campo): string | null => {
    if (c.tipo === "termino") {
      const terminos = ficha.terminos.filter((t) => t.campoId === c.id);
      return terminos.length
        ? terminos.map((t) => t.etiqueta ?? `${t.valorOriginal} (sin normalizar)`).join(", ")
        : null;
    }
    const v = valores[c.clave];
    if (v === undefined || v === null) return null;
    if (c.tipo === "si_no") return v ? "Sí" : "No";
    if (c.tipo === "diccionario") return etiquetas?.get(v as number) ?? "…";
    return String(v);
  };
  const generales = (
    [
      ["coleccion", "Colección", ficha.coleccion?.nombre ?? null],
      ["regimen_tenencia", "Régimen de tenencia", ficha.regimen?.nombre ?? null],
      ["regimen_tenencia", "Condiciones de uso", ficha.condicionesUso],
      ["ubicacion", "Ubicación", ficha.ubicacion?.nombre ?? null],
    ] as const
  )
    .filter(([clave]) => ve(clave))
    .map(([clave, etiqueta, valor]) => ({ clave: `${clave}:${etiqueta}`, etiqueta, valor }));

  return [
    { grupo: null, filas: generales },
    ...porGrupo(
      camposEditables(
        campos.filter((c) => ve(c.clave)),
        valores,
      ),
    ).map(([grupo, delGrupo]) => ({
      grupo,
      filas: delGrupo.map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, valor: texto(c) })),
    })),
  ];
}

/** Las etiquetas de todos los valores de diccionario, por id. */
export function etiquetasDe(diccionarios: { valores: { id: number; etiqueta: string }[] }[] | undefined) {
  return diccionarios && new Map(diccionarios.flatMap((d) => d.valores).map((v) => [v.id, v.etiqueta]));
}
