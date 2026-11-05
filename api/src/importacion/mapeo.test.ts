// Pruebas de la conversión de filas (RF-30, RF-31, RF-37), sin BD: el catálogo se arma a mano.
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { leerHoja } from "../compartido/hoja";
import type { Campo } from "../piezas/campos";
import { type Catalogo, leerFecha, leerNumero, mapearFila, separarCodigos, ubicarColumnas } from "./mapeo";

const campo = (clave: string, tipo: Campo["tipo"], extra: Partial<Campo> = {}): [string, Campo] => [
  clave,
  {
    id: clave.length,
    clave,
    etiqueta: clave,
    tipo,
    obligatorio: false,
    activo: true,
    tesauroId: null,
    diccionarioId: null,
    ...extra,
  },
];

const catalogo: Catalogo = {
  campos: new Map([
    campo("denominacion", "sistema", { obligatorio: true }),
    campo("coleccion", "sistema"),
    campo("autor", "texto", { obligatorio: true }),
    campo("medidas", "medida"),
    campo("fecha_ingreso", "fecha"),
    campo("materiales", "termino", { id: 99, tesauroId: 7 }),
    campo("estado_conservacion", "diccionario", { diccionarioId: 3 }),
  ]),
  tipos: new Map([
    [1, { id: 1, nombre: "Código I", formato: "^I-\\d+$", formatoEtiqueta: "I- y números", activo: true }],
  ]),
  diccionarios: new Map([[3, new Map([["bueno", 31]])]]),
  tesauros: new Map([
    [
      7,
      new Map([
        ["madera", 70],
        ["arcilla", 71],
      ]),
    ],
  ]),
  colecciones: new Map([["textiles", 5]]),
  ubicaciones: new Map(),
  regimenes: new Map(),
};

describe("importacion: lectura de valores", () => {
  it("lee las fechas del inventario y descarta lo que no es una fecha", () => {
    expect(leerFecha("1998-01-12")).toBe("1998-01-12");
    expect(leerFecha("12/01/1998")).toBe("1998-01-12");
    expect(leerFecha("12-ene.-1998")).toBe("1998-01-12");
    expect(leerFecha("9-set.-05")).toBe("2005-09-09");
    expect(leerFecha("31/02/2001")).toBeNull();
    expect(leerFecha("1998")).toBeNull();
    expect(leerFecha("s/f")).toBeNull();
  });

  it("lee números con coma o punto, no con unidades", () => {
    expect(leerNumero("1,5")).toBe(1.5);
    expect(leerNumero(" 20 ")).toBe(20);
    expect(leerNumero("30 cm")).toBeNull();
  });

  it("separa los códigos concatenados y deja fuera el texto sin dígitos (RF-31)", () => {
    expect(separarCodigos("COL 012 / 4512 / A-0034")).toEqual(["COL 012", "4512", "A-0034"]);
    expect(separarCodigos("I-00012\n\nVer ficha antigua")).toEqual(["I-00012"]);
  });
});

describe("importacion: una fila a la ficha", () => {
  const encabezados = [
    "Código",
    "Título",
    "Alto",
    "Ancho",
    "Material",
    "Estado",
    "Colección",
    "Ingreso",
    "Registrador",
  ];
  const destinos = ubicarColumnas(encabezados, [
    { encabezado: "código", destino: { identificador: 1 } },
    { encabezado: "TÍTULO", destino: { campo: "denominacion" } },
    { encabezado: "Alto", destino: { campo: "medidas" } },
    { encabezado: "Ancho", destino: { campo: "medidas" } },
    { encabezado: "Material", destino: { campo: "materiales" } },
    { encabezado: "Estado", destino: { campo: "estado_conservacion" } },
    { encabezado: "Colección", destino: { campo: "coleccion" } },
    { encabezado: "Ingreso", destino: { campo: "fecha_ingreso" } },
  ]);

  it("convierte cada columna según su campo y conserva todas las celdas en el origen", () => {
    const m = mapearFila(
      encabezados,
      destinos,
      [
        "I-00012 / i-12",
        "Mate burilado",
        "30",
        "20",
        "Madera, pan de oro",
        "Bueno",
        "Textiles",
        "12-ene.-1998",
        "Persona X",
      ],
      catalogo,
    );
    expect(m.rechazada).toBe(false);
    expect(m.datos).toMatchObject({
      denominacion: "Mate burilado",
      identificadores: [{ tipoId: 1, valor: "I-00012", normalizado: "I12" }],
      coleccionId: 5,
      valores: {
        medidas: "Alto: 30\nAncho: 20",
        materiales: [70],
        estado_conservacion: 31,
        fecha_ingreso: "1998-01-12",
      },
      historicos: [{ campoId: 99, valor: "pan de oro" }],
    });
    expect(m.origen[0]).toEqual(["Código", "I-00012 / i-12"]);
    expect(m.origen.at(-1)).toEqual(["Registrador", "Persona X"]);
    // El segundo código no cumple el formato del tipo: no se pierde (queda en el origen), pero se avisa.
    expect(m.observaciones.map((o) => o.mensaje)).toEqual([
      "«i-12» no tiene el formato de «Código I»: I- y números",
      "«autor» es obligatorio: la pieza queda incompleta",
    ]);
  });

  it("lo que no existe en el catálogo no se crea: queda como observación y en el origen", () => {
    const m = mapearFila(encabezados, destinos, ["", "Retablo", "", "", "", "Regular", "Cerámicas", "s/f"], catalogo);
    expect(m.datos.valores).toEqual({});
    expect(m.datos.coleccionId).toBeNull();
    expect(m.observaciones.map((o) => o.campo)).toEqual(["Estado", "Colección", "Ingreso", "autor"]);
  });

  it("sin denominación, la fila se rechaza", () => {
    expect(mapearFila(encabezados, destinos, ["I-00099"], catalogo).rechazada).toBe(true);
  });
});

describe("importacion: lectura del Excel", () => {
  it("entrega las fechas de las celdas de fecha como AAAA-MM-DD", async () => {
    const hoja = XLSX.utils.aoa_to_sheet([["Fecha"], [35000]]);
    hoja.A2!.z = "m/d/yy";
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, "Inventario");
    const bytes = new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    expect(await leerHoja(bytes)).toEqual([["Fecha"], ["1995-10-28"]]);
  });
});
