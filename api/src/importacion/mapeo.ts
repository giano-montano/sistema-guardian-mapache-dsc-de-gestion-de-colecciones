// Componente `importacion`: de una fila del Excel a los datos de la ficha (RF-29 a RF-31, RF-37). Son funciones puras:
// reciben el catálogo ya leído y no tocan la BD, así que se prueban sin ella y procesan miles de filas sin ir y venir.
//
// Nada se inventa: lo que no coincide con el catálogo (una colección, un valor de diccionario) queda como observación
// y sigue en los datos de origen; un término sin coincidencia queda como valor histórico para normalizar (RF-21).
import type { ColumnaMapeo } from "@matp/esquemas";
import type { z } from "zod";
import { normalizarCodigo, paraComparar } from "../compartido/normalizar";
import { type Campo, LIMITE_TEXTO } from "../piezas/campos";

export type Columna = z.infer<typeof ColumnaMapeo>;

export interface Catalogo {
  campos: Map<string, Campo>;
  tipos: Map<
    number,
    { id: number; nombre: string; formato: string | null; formatoEtiqueta: string | null; activo: boolean }
  >;
  /** Por id de diccionario, valor comparable → id. */
  diccionarios: Map<number, Map<string, number>>;
  /** Por id de tesauro, término o sinónimo comparable → id del término preferido. */
  tesauros: Map<number, Map<string, number>>;
  /** Nombre o ruta comparable → id. */
  colecciones: Map<string, number>;
  ubicaciones: Map<string, number>;
  regimenes: Map<string, number>;
}

export interface DatosFila {
  denominacion: string | null;
  identificadores: { tipoId: number; valor: string; normalizado: string }[];
  valores: Record<string, string | number | boolean | number[]>;
  historicos: { campoId: number; valor: string }[];
  coleccionId: number | null;
  ubicacionId: number | null;
  regimenId: number | null;
  estadoId: number | null;
}

export interface Observacion {
  campo: string;
  mensaje: string;
}

export interface FilaMapeada {
  datos: DatosFila;
  /** Todas las celdas con valor, como [encabezado, valor] en el orden del archivo (RF-37). */
  origen: [string, string][];
  observaciones: Observacion[];
  /** Sin denominación no hay pieza: la fila se rechaza (RF-34). */
  rechazada: boolean;
}

/** Encabezado comparable: sin tildes, en minúsculas y con los espacios simples. */
export const encabezadoComparable = (s: string) => paraComparar(s).replace(/\s+/g, " ");

const MESES: Record<string, number> = {
  ene: 1,
  feb: 2,
  mar: 3,
  abr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  sep: 9,
  oct: 10,
  nov: 11,
  dic: 12,
};

function fechaValida(a: number, m: number, d: number) {
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const anioCompleto = (a: string) => (a.length === 2 ? Number(a) + (Number(a) > 30 ? 1900 : 2000) : Number(a));

/**
 * Una fecha del inventario como AAAA-MM-DD. Admite la que ya viene así (las celdas de fecha de Excel), DD/MM/AAAA y la
 * forma «12-ene.-1998» que muestra el perfil del lab. Lo demás (un año suelto, «s/f») no es una fecha: null.
 */
export function leerFecha(texto: string): string | null {
  const t = texto.trim().toLowerCase();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return fechaValida(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) return fechaValida(anioCompleto(m[3]!), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s/-]+([a-z]{3})[a-z]*\.?[\s/-]+(\d{2}|\d{4})$/.exec(paraComparar(t));
  if (m && MESES[m[2]!]) return fechaValida(anioCompleto(m[3]!), MESES[m[2]!]!, Number(m[1]));
  return null;
}

/** Un número con coma o punto decimal («1,5», «1.5»). Con texto alrededor («30 cm») no es un número. */
export function leerNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, "");
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

export function leerSiNo(texto: string): boolean | null {
  const t = paraComparar(texto);
  if (["si", "s", "x", "true", "verdadero", "1"].includes(t)) return true;
  if (["no", "n", "false", "falso", "0"].includes(t)) return false;
  return null;
}

/**
 * Los códigos de una celda (RF-31): varios separados por « / », «;» o un salto de línea («códigos concatenados»).
 * Solo cuentan las partes con algún dígito; el texto que acompaña al código («Ver ficha antigua») sigue en el origen.
 */
export function separarCodigos(texto: string): string[] {
  return texto
    .split(/\s+\/\s+|;|\n/)
    .map((p) => p.trim())
    .filter((p) => /\d/.test(p));
}

/** Los valores de un campo con tesauro: varios separados por coma, «;», « / » o un salto de línea. */
const separarTerminos = (texto: string) =>
  texto
    .split(/,|;|\n|\s+\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

/** El índice de columna de cada destino, comparando encabezados (el orden del archivo no importa). */
export function ubicarColumnas(encabezados: string[], columnas: Columna[]) {
  const destinos = new Map(columnas.map((c) => [encabezadoComparable(c.encabezado), c.destino]));
  return encabezados.map((e) => destinos.get(encabezadoComparable(e)) ?? null);
}

/** Convierte una fila. `destinos[i]` es el destino de la columna i (de `ubicarColumnas`). */
export function mapearFila(
  encabezados: string[],
  destinos: ReturnType<typeof ubicarColumnas>,
  celdas: string[],
  cat: Catalogo,
): FilaMapeada {
  const datos: DatosFila = {
    denominacion: null,
    identificadores: [],
    valores: {},
    historicos: [],
    coleccionId: null,
    ubicacionId: null,
    regimenId: null,
    estadoId: null,
  };
  const origen: [string, string][] = [];
  const observaciones: Observacion[] = [];
  const observar = (campo: string, mensaje: string) => observaciones.push({ campo, mensaje });
  // Varias columnas pueden ir al mismo campo de texto (alto, ancho y peso a «medidas»): se juntan con su encabezado.
  const textos = new Map<string, { encabezado: string; valor: string }[]>();

  encabezados.forEach((encabezado, i) => {
    const valor = (celdas[i] ?? "").trim();
    if (!valor) return;
    origen.push([encabezado || `Columna ${i + 1}`, valor]);
    const destino = destinos[i];
    if (!destino) return;

    if ("identificador" in destino) {
      const tipo = cat.tipos.get(destino.identificador);
      if (!tipo || !tipo.activo) return observar(encabezado, "El tipo de identificador no existe o está inactivo");
      const codigos = separarCodigos(valor);
      if (!codigos.length) return observar(encabezado, `«${valor}» no tiene un código reconocible`);
      for (const codigo of codigos) {
        if (tipo.formato && !new RegExp(tipo.formato).test(codigo)) {
          observar(
            encabezado,
            `«${codigo}» no tiene el formato de «${tipo.nombre}»: ${tipo.formatoEtiqueta ?? ""}`.trim(),
          );
          continue;
        }
        const normalizado = normalizarCodigo(codigo);
        if (!datos.identificadores.some((x) => x.tipoId === tipo.id && x.normalizado === normalizado))
          datos.identificadores.push({ tipoId: tipo.id, valor: codigo, normalizado });
      }
      return;
    }

    const campo = cat.campos.get(destino.campo);
    if (!campo) return observar(encabezado, `El campo «${destino.campo}» ya no existe en el catálogo`);
    const noExiste = (que: string) =>
      observar(encabezado, `«${valor}» no existe en ${que}: queda en los datos de origen`);
    const yaTiene = (actual: unknown) => {
      if (actual === null || actual === undefined) return false;
      observar(encabezado, `«${campo.etiqueta}» ya vino en otra columna: se usó la primera`);
      return true;
    };

    switch (campo.tipo) {
      case "sistema": {
        if (campo.clave === "denominacion") {
          if (!yaTiene(datos.denominacion)) datos.denominacion = valor.slice(0, 500);
        } else if (campo.clave === "coleccion") {
          const id = cat.colecciones.get(paraComparar(valor));
          if (id === undefined) noExiste("las colecciones");
          else if (!yaTiene(datos.coleccionId)) datos.coleccionId = id;
        } else if (campo.clave === "ubicacion") {
          const id = cat.ubicaciones.get(paraComparar(valor));
          if (id === undefined) noExiste("las ubicaciones");
          else if (!yaTiene(datos.ubicacionId)) datos.ubicacionId = id;
        } else if (campo.clave === "regimen_tenencia") {
          const id = cat.regimenes.get(paraComparar(valor));
          if (id === undefined) noExiste("los regímenes de tenencia");
          else if (!yaTiene(datos.regimenId)) datos.regimenId = id;
        } else if (campo.clave === "estado") {
          const id = campo.diccionarioId
            ? cat.diccionarios.get(campo.diccionarioId)?.get(paraComparar(valor))
            : undefined;
          if (id === undefined) noExiste("los estados de la pieza");
          else if (!yaTiene(datos.estadoId)) datos.estadoId = id;
        } else observar(encabezado, `«${campo.etiqueta}» no se importa desde una columna`);
        return;
      }
      case "texto":
      case "texto_largo":
      case "medida":
        textos.set(campo.clave, [...(textos.get(campo.clave) ?? []), { encabezado, valor }]);
        return;
      case "numero": {
        const n = leerNumero(valor);
        if (n === null) observar(encabezado, `«${valor}» no es un número: queda en los datos de origen`);
        else if (!yaTiene(datos.valores[campo.clave])) datos.valores[campo.clave] = n;
        return;
      }
      case "fecha": {
        const f = leerFecha(valor);
        if (f === null)
          observar(encabezado, `«${valor}» no es una fecha (AAAA-MM-DD o DD/MM/AAAA): queda en los datos de origen`);
        else if (!yaTiene(datos.valores[campo.clave])) datos.valores[campo.clave] = f;
        return;
      }
      case "si_no": {
        const b = leerSiNo(valor);
        if (b === null) observar(encabezado, `«${valor}» no es sí o no: queda en los datos de origen`);
        else if (!yaTiene(datos.valores[campo.clave])) datos.valores[campo.clave] = b;
        return;
      }
      case "diccionario": {
        const id = campo.diccionarioId
          ? cat.diccionarios.get(campo.diccionarioId)?.get(paraComparar(valor))
          : undefined;
        if (id === undefined) noExiste(`la lista de «${campo.etiqueta}»`);
        else if (!yaTiene(datos.valores[campo.clave])) datos.valores[campo.clave] = id;
        return;
      }
      case "termino": {
        const tesauro = campo.tesauroId ? cat.tesauros.get(campo.tesauroId) : undefined;
        const ids = new Set<number>(
          Array.isArray(datos.valores[campo.clave]) ? (datos.valores[campo.clave] as number[]) : [],
        );
        for (const parte of separarTerminos(valor)) {
          const id = tesauro?.get(paraComparar(parte));
          if (id !== undefined) ids.add(id);
          else if (!datos.historicos.some((h) => h.campoId === campo.id && h.valor === parte))
            datos.historicos.push({ campoId: campo.id, valor: parte });
        }
        if (ids.size) datos.valores[campo.clave] = [...ids];
        return;
      }
    }
  });

  for (const [clave, partes] of textos) {
    const campo = cat.campos.get(clave)!;
    const texto = partes.length === 1 ? partes[0]!.valor : partes.map((p) => `${p.encabezado}: ${p.valor}`).join("\n");
    const limite = LIMITE_TEXTO[campo.tipo as keyof typeof LIMITE_TEXTO];
    if (texto.length > limite)
      observar(campo.etiqueta, `Pasa de ${limite.toLocaleString("es-PE")} caracteres: queda en los datos de origen`);
    else datos.valores[clave] = texto;
  }

  const rechazada = !datos.denominacion;
  if (rechazada) observar("Denominación", "La fila no tiene denominación: no se puede crear la pieza");
  // Los obligatorios que faltan no rechazan la fila: la pieza se carga incompleta y pendiente (RF-27, RF-34).
  for (const c of cat.campos.values()) {
    if (!c.activo || !c.obligatorio || c.clave === "denominacion") continue;
    const tiene =
      c.clave === "identificadores"
        ? datos.identificadores.length > 0
        : c.clave === "coleccion"
          ? datos.coleccionId !== null
          : c.clave === "ubicacion"
            ? datos.ubicacionId !== null
            : c.clave === "regimen_tenencia"
              ? datos.regimenId !== null
              : c.clave === "estado"
                ? datos.estadoId !== null
                : c.tipo === "termino"
                  ? datos.valores[c.clave] !== undefined || datos.historicos.some((h) => h.campoId === c.id)
                  : datos.valores[c.clave] !== undefined;
    if (!tiene) observar(c.etiqueta, `«${c.etiqueta}» es obligatorio: la pieza queda incompleta`);
  }
  return { datos, origen, observaciones, rechazada };
}
