// Pruebas de la importación de tesauros (RF-17). La validación y la carga se prueban con las filas ya leídas (las
// pruebas corren sin bucket); la lectura de la hoja, con un CSV y un Excel de verdad en el worker_thread.
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool, transaccion } from "../compartido/db";
import { leerHoja } from "../compartido/hoja";
import { ErrorDeNegocio } from "../http/errores";
import { importarTesauro } from "./importacion";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;

const CABECERA = [
  "término",
  "término genérico",
  "sinónimos",
  "nota de alcance",
  "código de origen",
  "código del genérico",
];

beforeAll(async () => {
  [admin, catalogador] = await Promise.all([sesionDe("admin"), sesionDe("catalogador")]);
});

async function nuevoTesauro() {
  const res = await admin.pedir("POST", "/api/vocabularios/tesauros", {
    nombre: `Importado ${azar()}`,
    fuente: "externo",
  });
  return ((await res.json()) as { id: number }).id;
}

const importar = (tesauroId: number, filas: string[][]) =>
  transaccion((tx) => importarTesauro(tx, tesauroId, filas, "materiales.xlsx", admin.id));

/** Los errores por fila de una importación rechazada. */
async function erroresDe(tesauroId: number, filas: string[][]) {
  try {
    await importar(tesauroId, filas);
  } catch (e) {
    if (e instanceof ErrorDeNegocio) return { mensaje: e.message, detalles: e.detalles ?? [] };
    throw e;
  }
  throw new Error("La importación debía fallar");
}

const terminosDe = async (tesauroId: number) =>
  (
    await pool.query<{ etiqueta: string; padre: string | null; codigo_origen: string | null; sinonimos: string[] }>(
      `select t.etiqueta, p.etiqueta as padre, t.codigo_origen,
              array(select s.etiqueta from sinonimo s where s.termino_id = t.id order by s.etiqueta) as sinonimos
         from termino t left join termino p on p.id = t.padre_id
        where t.tesauro_id = $1 order by t.etiqueta`,
      [tesauroId],
    )
  ).rows;

describe("vocabularios: importación de tesauros (RF-17)", () => {
  it("carga la jerarquía por nombre o por código, los sinónimos y la referencia de origen, auditada en lote", async () => {
    const tesauroId = await nuevoTesauro();
    const resultado = await importar(tesauroId, [
      CABECERA,
      ["Loza", "", "", "", "300010670", "300010669"], // el genérico viene después, y por código
      ["Cerámica", "", "Alfarería | Barro cocido", "Objetos de arcilla cocida", "300010669", ""],
      ["Porcelana", "cerámica", "", "", "", ""], // por nombre, sin importar tildes ni mayúsculas
      ["", "", "", "", "", ""],
    ]);
    expect(resultado).toEqual({ creados: 3, omitidos: 0, sinonimos: 2 });
    expect(await terminosDe(tesauroId)).toEqual([
      { etiqueta: "Cerámica", padre: null, codigo_origen: "300010669", sinonimos: ["Alfarería", "Barro cocido"] },
      { etiqueta: "Loza", padre: "Cerámica", codigo_origen: "300010670", sinonimos: [] },
      { etiqueta: "Porcelana", padre: "Cerámica", codigo_origen: null, sinonimos: [] },
    ]);

    const { rows } = await pool.query<{ id: number }>(
      `select id::int from termino where tesauro_id = $1 and etiqueta = 'Loza'`,
      [tesauroId],
    );
    expect(await auditoriaDe("termino", rows[0]!.id)).toMatchObject([
      {
        operacion: "crear",
        usuario_id: admin.id,
        valor_nuevo: { importadoDe: "materiales.xlsx", codigoOrigen: "300010670" },
      },
    ]);
    expect(await auditoriaDe("tesauro", tesauroId)).toContainEqual(
      expect.objectContaining({ operacion: "importar", valor_nuevo: { archivo: "materiales.xlsx", ...resultado } }),
    );
  });

  it("omite los términos que ya existen, pero los usa como genéricos", async () => {
    const tesauroId = await nuevoTesauro();
    await importar(tesauroId, [["Término"], ["Textil"]]);
    const resultado = await importar(tesauroId, [
      ["TERMINO", "Termino generico"], // los títulos se reconocen sin tildes ni mayúsculas
      ["textil", ""],
      ["Tapiz", "Textil"],
    ]);
    expect(resultado).toEqual({ creados: 1, omitidos: 1, sinonimos: 0 });
    expect((await terminosDe(tesauroId)).map((t) => [t.etiqueta, t.padre])).toEqual([
      ["Tapiz", "Textil"],
      ["Textil", null],
    ]);
  });

  it("si una fila tiene un error, informa todas las filas con error y no carga nada", async () => {
    const tesauroId = await nuevoTesauro();
    await importar(tesauroId, [
      ["término", "sinónimos"],
      ["Madera", "Leño"],
    ]);
    const { mensaje, detalles } = await erroresDe(tesauroId, [
      CABECERA,
      ["Metal", "", "", "", "M1", ""],
      ["", "Metal", "", "", "", ""], // 3: sin término
      ["metal", "", "", "", "", ""], // 4: repetido
      ["Plata", "Mineral", "", "", "", ""], // 5: genérico inexistente
      ["Oro", "", "Madera", "", "", ""], // 6: sinónimo que es término preferido
      ["Leño", "", "", "", "", ""], // 7: ya es sinónimo de Madera
      ["Cobre", "", "", "", "M1", ""], // 8: código repetido
      ["A", "B", "", "", "", ""], // 9 y 10: ciclo
      ["B", "A", "", "", "", ""],
    ]);
    expect(mensaje).toContain("no se cargó nada");
    expect(detalles.map((d) => d.campo)).toEqual([
      "fila 3",
      "fila 4",
      "fila 5",
      "fila 6",
      "fila 7",
      "fila 8",
      "fila 9",
      "fila 10",
    ]);
    expect(detalles[2]!.mensaje).toContain("«Mineral»");
    expect((await terminosDe(tesauroId)).map((t) => t.etiqueta)).toEqual(["Madera"]);
  });

  it("compara como la BD, ubica por código a un término existente que no lo tenía, y no admite un sinónimo igual al término", async () => {
    const tesauroId = await nuevoTesauro();
    await importar(tesauroId, [["término"], ["Cerámica"]]); // creada sin código
    const { detalles } = await erroresDe(tesauroId, [
      CABECERA,
      ["Søndre", "", "", "", "", ""],
      ["Sondre", "", "", "", "", ""], // 3: igual a la anterior para matp_unaccent (ø → o)
      ["Gres", "", "gres", "", "", ""], // 4: el sinónimo repite el término
    ]);
    expect(detalles.map((d) => [d.campo, d.mensaje])).toEqual([
      ["fila 3", expect.stringContaining("repetido") as string],
      ["fila 4", expect.stringContaining("repite el término") as string],
    ]);
    const resultado = await importar(tesauroId, [
      CABECERA,
      ["Cerámica", "", "", "", "300010669", ""],
      ["Loza", "", "", "", "300010670", "300010669"],
    ]);
    expect(resultado).toEqual({ creados: 1, omitidos: 1, sinonimos: 0 });
    expect((await terminosDe(tesauroId)).find((t) => t.etiqueta === "Loza")?.padre).toBe("Cerámica");
  });

  it("pide la columna «término» en la primera fila", async () => {
    const tesauroId = await nuevoTesauro();
    const { mensaje } = await erroresDe(tesauroId, [
      ["nombre", "padre"],
      ["Cerámica", ""],
    ]);
    expect(mensaje).toContain("«término»");
  });

  it("lee la primera hoja de un CSV en UTF-8 (con «;») y de un Excel, en un worker_thread", async () => {
    const csv = new TextEncoder().encode("﻿término;sinónimos\nCerámica;Alfarería | Barro\nÑandutí;\n");
    expect(await leerHoja(csv)).toEqual([
      ["término", "sinónimos"],
      ["Cerámica", "Alfarería | Barro"],
      ["Ñandutí", ""],
    ]);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      libro,
      XLSX.utils.aoa_to_sheet([
        ["término", "código de origen"],
        ["Loza", 300010670],
      ]),
      "Hoja1",
    );
    const xlsx = new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    expect(await leerHoja(xlsx)).toEqual([
      ["término", "código de origen"],
      ["Loza", "300010670"],
    ]);
  });

  it("firma la subida de la hoja solo para quien administra los vocabularios", async () => {
    const tesauroId = await nuevoTesauro();
    const pedir = (quien: Sesion) =>
      quien.pedir("POST", `/api/vocabularios/tesauros/${tesauroId}/importacion/subida`, {
        tipoContenido: "text/csv",
        bytes: 1200,
      });
    expect((await pedir(catalogador)).status).toBe(403);
    const res = await pedir(admin);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { clave: string }).clave).toMatch(/^imports\/tesauros\/[0-9a-f-]{36}\.csv$/);
    const otra = await admin.pedir("POST", `/api/vocabularios/tesauros/${tesauroId}/importacion`, {
      clave: "p/1/fotos/x.csv",
      nombreArchivo: "x.csv",
    });
    expect(otra.status).toBe(422);
  });
});
