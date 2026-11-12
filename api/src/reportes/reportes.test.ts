// Pruebas de los reportes (RF-45 a RF-47) y las exportaciones (RF-48, RF-49), con datos sintéticos.
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { azar, iniciarSesion, pedir, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let consulta: Sesion;
let catalogador: Sesion;
let padre: number;
let hija: number;
let exhibido: number;
let almacenado: number;
const marca = `Reporte ${azar()}`;

async function alta(ruta: string, cuerpo: Record<string, unknown>, quien = admin) {
  const res = await quien.pedir("POST", ruta, cuerpo);
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

beforeAll(async () => {
  [admin, consulta, catalogador] = await Promise.all([
    sesionDe("admin"),
    sesionDe("consulta"),
    sesionDe("catalogador"),
  ]);
  padre = await alta("/api/colecciones", { nombre: `Textiles ${azar()}` });
  hija = await alta("/api/colecciones", { nombre: "Mantas", padreId: padre });
  const { rows } = await pool.query<{ id: number; etiqueta: string }>(
    `select v.id::int, v.etiqueta from valor_diccionario v join diccionario d on d.id = v.diccionario_id
      where d.clave = 'estado_pieza'`,
  );
  exhibido = rows.find((r) => r.etiqueta === "Exhibido")!.id;
  almacenado = rows.find((r) => r.etiqueta === "Almacenado")!.id;
  const pieza = (denominacion: string, coleccionId: number, estadoId: number, autor?: string) =>
    alta(
      "/api/piezas",
      {
        denominacion: `${denominacion} ${marca}`,
        identificadores: [],
        coleccionId,
        estadoId,
        valores: autor ? { autor } : {},
      },
      catalogador,
    );
  await pieza("Manta roja", hija, exhibido, "Tejedora sintética");
  await pieza("Manta azul", hija, almacenado);
  await pieza("Faja", padre, exhibido);
});

describe("reportes en pantalla (RF-45 a RF-47)", () => {
  it("el inventario de una colección incluye sus subcolecciones, con título, filtros y total (RF-45)", async () => {
    const res = await consulta.pedir("GET", `/api/reportes/inventario?coleccionId=${padre}`);
    expect(res.status).toBe(200);
    const r = (await res.json()) as {
      titulo: string;
      filtros: string[];
      total: number;
      piezas: { coleccion: string }[];
    };
    expect(r).toMatchObject({ titulo: "Inventario", total: 3 });
    expect(r.filtros[0]).toContain("con sus subcolecciones");
    expect(r.piezas.map((p) => p.coleccion)).toContainEqual(expect.stringMatching(/ › Mantas$/));
  });

  it("trae las cifras del alcance y cuántas piezas tiene cada colección, de mayor a menor", async () => {
    const r = (await (await consulta.pedir("GET", `/api/reportes/inventario?coleccionId=${padre}`)).json()) as {
      resumen: Record<string, number | null>;
      porColeccion: { coleccion: string; total: number }[];
    };
    // Las incompletas dependen de los campos obligatorios, que otras pruebas cambian en paralelo.
    expect(r.resumen).toEqual({
      piezas: 3,
      incompletas: expect.any(Number) as unknown,
      sinColeccion: 0,
      sinEstado: 0,
      sinUbicacion: 3,
    });
    expect(r.porColeccion).toEqual([
      { coleccion: expect.stringMatching(/ › Mantas$/) as unknown, total: 2 },
      { coleccion: expect.not.stringMatching(/›/) as unknown, total: 1 },
    ]);
  });

  it("agrupa por estado con el subtotal de cada grupo (RF-46)", async () => {
    const r = (await (await consulta.pedir("GET", `/api/reportes/estados?coleccionId=${padre}`)).json()) as {
      total: number;
      grupos: { grupo: string; total: number }[];
    };
    expect(r.total).toBe(3);
    expect(r.grupos).toMatchObject([
      { grupo: "Almacenado", total: 1 },
      { grupo: "Exhibido", total: 2 },
    ]);
    // Cada grupo trae el id de su estado: con él, la búsqueda lista exactamente las piezas del grupo.
    const exhibido = (r.grupos as unknown as { id: number; total: number }[])[1]!;
    const listado = await consulta.pedir("GET", `/api/consulta/piezas?estadoId=${exhibido.id}&coleccionId=${padre}`);
    expect(((await listado.json()) as { total: number }).total).toBe(exhibido.total);
  });

  it("lista las incompletas con lo que les falta y la completitud por colección (RF-47)", async () => {
    const campo = await admin.pedir("POST", "/api/configuracion/campos", {
      grupo: "Catalogación",
      etiqueta: `Obligatorio de reporte ${azar()}`,
      tipo: "texto",
      obligatorio: true,
    });
    const { id: campoId } = (await campo.json()) as { id: number };
    try {
      const r = (await (await consulta.pedir("GET", `/api/reportes/incompletas?coleccionId=${hija}`)).json()) as {
        total: number;
        completitud: { piezas: number; incompletas: number; porcentaje: number }[];
        piezas: { faltantes: string[] }[];
      };
      expect(r.total).toBe(2);
      expect(r.completitud).toEqual([expect.objectContaining({ piezas: 2, incompletas: 2, porcentaje: 0 })]);
      expect(r.piezas[0]!.faltantes).toContainEqual(expect.stringMatching(/^Obligatorio de reporte/));
    } finally {
      await admin.pedir("PATCH", `/api/configuracion/campos/${campoId}`, { obligatorio: false });
    }
  });
});

describe("archivos (RF-48, RF-49)", () => {
  it("descarga el reporte en Excel con su cabecera y en PDF; sin consulta:exportar, 403", async () => {
    const xlsx = await admin.pedir("GET", `/api/reportes/inventario/archivo?formato=xlsx&coleccionId=${padre}`);
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers.get("content-disposition")).toContain("Inventario");
    const libro = XLSX.read(new Uint8Array(await xlsx.arrayBuffer()));
    const filas = XLSX.utils.sheet_to_json<string[]>(libro.Sheets.Reporte!, { header: 1 });
    expect(filas[0]).toEqual(["Inventario"]);
    expect(filas.flat()).toContain(`Faja ${marca}`);
    expect(filas.flat()).toContain("Total: 3 piezas");
    expect(filas).toContainEqual(["Piezas", "3"]);
    expect(filas).toContainEqual(["Colección", "Piezas"]);

    const pdf = await admin.pedir("GET", `/api/reportes/estados/archivo?formato=pdf&coleccionId=${padre}`);
    expect(pdf.status).toBe(200);
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe("%PDF-");

    expect((await consulta.pedir("GET", `/api/reportes/inventario/archivo?formato=xlsx`)).status).toBe(403);
  });

  it("exporta los resultados de una búsqueda, todas las páginas y con los mismos filtros (RF-48)", async () => {
    const res = await admin.pedir("GET", `/api/reportes/busqueda?coleccionId=${hija}&tamano=1`);
    expect(res.status).toBe(200);
    const libro = XLSX.read(new Uint8Array(await res.arrayBuffer()));
    const filas = XLSX.utils.sheet_to_json<Record<string, string>>(libro.Sheets.Piezas!);
    expect(filas.map((f) => f["Denominación"]).sort()).toEqual([`Manta azul ${marca}`, `Manta roja ${marca}`]);
    expect(filas.find((f) => f["Denominación"] === `Manta roja ${marca}`)).toMatchObject({
      Autor: "Tejedora sintética",
      "Estado de la pieza": "Exhibido",
    });
  });

  it("exporta todo el catálogo en CSV con todas las columnas; solo con configuracion:exportar (RF-49)", async () => {
    const res = await admin.pedir("GET", "/api/reportes/catalogo?formato=csv");
    expect(res.status).toBe(200);
    const texto = await res.text();
    const [cabecera] = texto.replace(/^\uFEFF/, "").split("\r\n");
    expect(cabecera!.split(";")).toEqual(
      expect.arrayContaining(["Id interno", "Denominación", "Autor", "Dada de baja"]),
    );
    expect(texto).toContain(`Manta roja ${marca}`);
    const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from pieza`);
    expect(texto.trimEnd().split("\r\n").length - 1).toBe(rows[0]!.n);
    expect((await catalogador.pedir("GET", "/api/reportes/catalogo?formato=csv")).status).toBe(403);
  });

  it("un valor que Excel tomaría como fórmula sale como texto en el CSV", async () => {
    await alta(
      "/api/piezas",
      { denominacion: `=HYPERLINK("x") ${marca}`, identificadores: [], coleccionId: hija },
      catalogador,
    );
    const texto = await (await admin.pedir("GET", "/api/reportes/catalogo?formato=csv")).text();
    expect(texto).toContain(`"'=HYPERLINK(""x"") ${marca}"`);
  });

  it("un campo oculto para el rol no sale en ninguna exportación (RF-57)", async () => {
    const rol = await alta("/api/acceso/roles", {
      nombre: `Exporta sin autor ${azar()}`,
      permisos: ["consulta:ver", "consulta:exportar", "configuracion:exportar"],
    });
    await admin.pedir("PUT", `/api/acceso/roles/${rol}/visibilidad`, { ocultos: ["autor", "estado"] });
    const usuario = `exporta_${azar()}`;
    const contrasena = `clave-de-prueba-${azar()}`;
    await alta("/api/acceso/usuarios", { nombre: "Exporta", usuario, contrasena, rolId: rol });
    const cookie = (await iniciarSesion(usuario, contrasena))!;

    const csv = await (await pedir("GET", "/api/reportes/catalogo?formato=csv", undefined, cookie)).text();
    expect(csv).not.toContain("Tejedora sintética");
    expect(csv.split("\r\n")[0]).not.toMatch(/Autor|Estado de la pieza/);
    // Sin piezas:aprobar, tampoco salen las bajas (RF-13).
    expect(csv.split("\r\n")[0]).not.toContain("Dada de baja");
    expect((await pedir("GET", `/api/reportes/estados?coleccionId=${padre}`, undefined, cookie)).status).toBe(403);
    const inventario = await pedir(
      "GET",
      `/api/reportes/inventario/archivo?formato=xlsx&coleccionId=${padre}`,
      undefined,
      cookie,
    );
    const filas = XLSX.utils.sheet_to_json<string[]>(
      XLSX.read(new Uint8Array(await inventario.arrayBuffer())).Sheets.Reporte!,
      {
        header: 1,
      },
    );
    expect(filas.flat()).not.toContain("Estado");
  });
});
