// Pruebas de la importación de piezas (RF-28 a RF-39) con filas SINTÉTICAS que usan los encabezados del perfil público
// del lab. Crear el lote se prueba con las filas ya leídas (las pruebas corren sin bucket); lo demás, por las rutas.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool, transaccion } from "../compartido/db";
import { crearLote } from "./lotes";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;
let codigoI: number;
let plantilla: { id: number; columnas: unknown[] };

const ENCABEZADOS = [
  "N°",
  "N° Inventario MATP (I)",
  "Título / Denominación",
  "Autor / Atribuido / Firmado",
  "Material",
  "Alto (cm)",
  "Ancho (cm)",
  "Fecha de ingreso a la colección",
  "Nombre del registrador",
];

beforeAll(async () => {
  [admin, catalogador] = await Promise.all([sesionDe("admin"), sesionDe("catalogador")]);
  codigoI = (await pool.query<{ id: number }>(`select id::int from tipo_identificador where nombre = 'Código I'`))
    .rows[0]!.id;
  const plantillas = (await (await admin.pedir("GET", "/api/importacion/plantillas")).json()) as {
    id: number;
    nombre: string;
    columnas: unknown[];
  }[];
  plantilla = plantillas.find((p) => p.nombre === "Inventario MATP")!;
});

/** Un código I que no existe todavía. */
const codigo = () => `I-${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

async function piezaCon(codigoI_: string, extra: Record<string, unknown> = {}) {
  const res = await catalogador.pedir("POST", "/api/piezas", {
    denominacion: "Existente",
    identificadores: [{ tipoId: codigoI, valor: codigoI_ }],
    ...extra,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** Crea el lote con estas filas (sin el encabezado) y lo procesa con la plantilla precargada. */
async function loteProcesado(filas: string[][]) {
  const id = await transaccion((tx) =>
    crearLote(tx, [ENCABEZADOS, ...filas], `imports/piezas/${randomUUID()}.xlsx`, "inventario.xlsx", admin.id),
  );
  const res = await admin.pedir("POST", `/api/importacion/lotes/${id}/procesar`, {
    plantillaId: plantilla.id,
    columnas: plantilla.columnas,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return { id, conteos: (await res.json()) as Record<string, number> };
}

type Fila = {
  numero: number;
  clase: string;
  observaciones: { mensaje: string }[];
  resultado: string | null;
  resultadoPiezaId: number | null;
};
const filas = async (id: string) =>
  ((await (await admin.pedir("GET", `/api/importacion/lotes/${id}/filas?tamano=100`)).json()) as { items: Fila[] })
    .items;

describe("importacion: un lote de punta a punta (RF-28 a RF-37)", () => {
  it("clasifica, pide decidir los duplicados, aplica y conserva el origen", async () => {
    const existente = codigo();
    const piezaExistente = await piezaCon(existente);
    const nuevo = codigo();
    const n = Number(existente.slice(2));
    const { id, conteos } = await loteProcesado([
      ["1", nuevo, "Mate burilado", "Taller de prueba", "Madera", "30", "20", "12-ene.-1998", "Registrador inventado"],
      ["2", `i ${n}`, "Retablo", "Autor nuevo", "", "", "", "", ""], // el mismo código escrito de otra forma (RF-31)
      ["3", codigo(), "", "", "", "", "", "", ""], // sin denominación
      ["4", nuevo, "Mate repetido", "", "", "", "", "", ""], // repite el código de la fila 2 de la hoja
    ]);
    expect(conteos).toEqual({ nueva: 1, actualizacion: 1, rechazada: 1, duplicado: 1 });

    // RF-35: qué cambiaría en la pieza existente, campo por campo.
    const detalle = (await (await admin.pedir("GET", `/api/importacion/lotes/${id}/filas/3`)).json()) as {
      clase: string;
      cambios: { campo: string; actual: string | null; entrante: string | null }[];
    };
    expect(detalle.clase).toBe("actualizacion");
    expect(detalle.cambios).toContainEqual({ campo: "Autor", actual: null, entrante: "Autor nuevo" });

    // RF-33: sin decidir el duplicado no se aprueba.
    expect((await admin.pedir("POST", `/api/importacion/lotes/${id}/aprobar`)).status).toBe(409);
    expect(
      (
        await admin.pedir("PUT", `/api/importacion/lotes/${id}/filas/5/decision`, {
          decision: "descartar",
          piezaId: null,
        })
      ).status,
    ).toBe(200);
    const aprobado = await admin.pedir("POST", `/api/importacion/lotes/${id}/aprobar`);
    expect(aprobado.status, await aprobado.clone().text()).toBe(200);
    expect(await aprobado.json()).toMatchObject({ estado: "aplicado", porAplicar: 0 });

    const resultado = Object.fromEntries((await filas(id)).map((f) => [f.numero, f]));
    expect([
      resultado[2]!.resultado,
      resultado[3]!.resultado,
      resultado[4]!.resultado,
      resultado[5]!.resultado,
    ]).toEqual(["creada", "actualizada", null, "descartada"]);

    // La pieza nueva: pendiente de curación (RF-40), con su origen (RF-37), su valor histórico (RF-21) y auditada en lote.
    const creada = resultado[2]!.resultadoPiezaId!;
    const ficha = (await (await admin.pedir("GET", `/api/consulta/piezas/${creada}`)).json()) as {
      revision: string;
      valores: Record<string, unknown>;
      terminos: { terminoId: number | null; valorOriginal: string }[];
      origen: { loteId: string; fila: number; datos: [string, string][] }[];
    };
    expect(ficha.revision).toBe("pendiente");
    expect(ficha.valores).toMatchObject({
      autor: "Taller de prueba",
      medidas: "Alto (cm): 30\nAncho (cm): 20",
      fecha_ingreso: "1998-01-12",
    });
    expect(ficha.terminos).toContainEqual(expect.objectContaining({ terminoId: null, valorOriginal: "Madera" }));
    expect(ficha.origen).toEqual([
      expect.objectContaining({
        loteId: id,
        fila: 2,
        datos: expect.arrayContaining([["Nombre del registrador", "Registrador inventado"]]),
      }),
    ]);
    const { rows: ids } = await pool.query(`select fuente, lote_id from identificador where pieza_id = $1`, [creada]);
    expect(ids).toEqual([{ fuente: "lote", lote_id: id }]);
    const auditoria = await pool.query(
      `select operacion from auditoria where lote_id = $1 and registro_id = $2 order by id`,
      [id, String(creada)],
    );
    expect(auditoria.rows.map((r) => r.operacion)).toEqual(["crear", "importar"]);

    // La existente se actualizó sin perder lo que tenía.
    const actualizada = (await (await admin.pedir("GET", `/api/consulta/piezas/${piezaExistente}`)).json()) as {
      denominacion: string;
      valores: Record<string, unknown>;
      revision: string;
    };
    expect(actualizada).toMatchObject({
      denominacion: "Retablo",
      valores: { autor: "Autor nuevo" },
      revision: "pendiente",
    });

    // RF-39: la bitácora tiene el lote con quién aprobó y sus resultados.
    const lote = (await (await admin.pedir("GET", `/api/importacion/lotes/${id}`)).json()) as Record<string, unknown>;
    expect(lote).toMatchObject({
      estado: "aplicado",
      aprobadoPor: `Prueba ${admin.usuario}`,
      plantilla: "Inventario MATP",
    });
    expect(lote.conteos).toMatchObject({ resultado_creada: 1, resultado_actualizada: 1, resultado_descartada: 1 });
    expect((await admin.pedir("POST", `/api/importacion/lotes/${id}/cancelar`)).status).toBe(409);
  });

  it("si la pieza cambió después de procesar, la fila queda en conflicto y la pieza no se toca (guía §4)", async () => {
    const existente = codigo();
    const pieza = await piezaCon(existente);
    const { id } = await loteProcesado([["1", existente, "Desde el Excel", "", "", "", "", "", ""]]);
    await catalogador.pedir("PATCH", `/api/piezas/${pieza}`, { denominacion: "Cambiada a mano" });
    expect((await admin.pedir("POST", `/api/importacion/lotes/${id}/aprobar`)).status).toBe(200);
    const [fila] = await filas(id);
    expect(fila).toMatchObject({ resultado: "conflicto" });
    expect(fila!.observaciones.at(-1)!.mensaje).toContain("cambió después de procesar");
    const ficha = (await (await admin.pedir("GET", `/api/consulta/piezas/${pieza}`)).json()) as {
      denominacion: string;
    };
    expect(ficha.denominacion).toBe("Cambiada a mano");
  });

  it("cancelar no toca ninguna pieza y queda auditado (RF-36)", async () => {
    const { id } = await loteProcesado([["1", codigo(), "Nunca llega", "", "", "", "", "", ""]]);
    expect((await catalogador.pedir("POST", `/api/importacion/lotes/${id}/cancelar`)).status).toBe(403);
    expect((await admin.pedir("POST", `/api/importacion/lotes/${id}/cancelar`)).status).toBe(200);
    expect((await admin.pedir("POST", `/api/importacion/lotes/${id}/aprobar`)).status).toBe(409);
    const { rowCount } = await pool.query(`select 1 from pieza where denominacion = 'Nunca llega'`);
    expect(rowCount).toBe(0);
    expect((await auditoriaDe("lote_importacion", id)).map((r) => r.operacion)).toEqual([
      "crear",
      "editar",
      "cancelar",
    ]);
  });

  it("un lote cortado se retoma: con el lease tomado responde ocupado; vencido, otra llamada lo termina", async () => {
    const { id } = await loteProcesado(
      Array.from({ length: 250 }, (_, i) => [String(i), codigo(), `Pieza de lote ${i}`, "", "", "", "", "", ""]),
    );
    // Simula una instancia que aprobó y murió con el lease tomado.
    await pool.query(
      `update lote_importacion set estado = 'aplicando', aprobado_por = $2, aprobado_en = now(),
              lease_hasta = now() + interval '1 minute', lease_dueno = gen_random_uuid() where id = $1`,
      [id, admin.id],
    );
    const ocupado = await admin.pedir("POST", `/api/importacion/lotes/${id}/aplicar`);
    expect(await ocupado.json()).toMatchObject({ ocupado: true, aplicadas: 0 });
    await pool.query(`update lote_importacion set lease_hasta = now() - interval '1 second' where id = $1`, [id]);
    const retomado = await admin.pedir("POST", `/api/importacion/lotes/${id}/aplicar`);
    expect(await retomado.json()).toMatchObject({ estado: "aplicado", aplicadas: 250, porAplicar: 0, ocupado: false });
  }, 60_000);
});

describe("importacion: criterios de duplicado y permisos", () => {
  it("un criterio configurado marca el posible duplicado con el criterio que lo detectó (RF-33)", async () => {
    const denominacion = `Huaco único ${azar()}`;
    const pieza = await piezaCon(codigo(), { denominacion });
    const { rows } = await pool.query<{ id: number }>(
      `insert into criterio_duplicado (campos, comparacion) values ('{denominacion}', 'exacta') returning id::int`,
    );
    try {
      const { id, conteos } = await loteProcesado([["1", "", denominacion.toUpperCase(), "", "", "", "", "", ""]]);
      expect(conteos).toEqual({ duplicado: 1 });
      const [fila] = (
        (await (await admin.pedir("GET", `/api/importacion/lotes/${id}/filas`)).json()) as {
          items: { candidatos: { piezaId: number; criterio: string }[] }[];
        }
      ).items;
      expect(fila!.candidatos).toEqual([
        expect.objectContaining({ piezaId: pieza, criterio: "Criterio: Denominación (iguales)" }),
      ]);
    } finally {
      await pool.query(`delete from criterio_duplicado where id = $1`, [rows[0]!.id]);
    }
  });

  it("sin permisos de importación, 403; sin la columna de la denominación, no se procesa", async () => {
    expect((await catalogador.pedir("GET", "/api/importacion/lotes")).status).toBe(403);
    const id = await transaccion((tx) =>
      crearLote(tx, [ENCABEZADOS, ["1", codigo(), "X"]], `imports/piezas/${randomUUID()}.xlsx`, "a.xlsx", admin.id),
    );
    expect(
      (await catalogador.pedir("POST", `/api/importacion/lotes/${id}/procesar`, { plantillaId: null, columnas: [] }))
        .status,
    ).toBe(403);
    const res = await admin.pedir("POST", `/api/importacion/lotes/${id}/procesar`, { plantillaId: null, columnas: [] });
    expect(res.status).toBe(422);
  });

  it("guarda una plantilla, la edita y rechaza un destino que no existe (RF-29)", async () => {
    const nombre = `Plantilla ${azar()}`;
    const columnas = [{ encabezado: "Título", destino: { campo: "denominacion" } }];
    const res = await admin.pedir("POST", "/api/importacion/plantillas", { nombre, columnas });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: number };
    const cambio = await admin.pedir("PUT", `/api/importacion/plantillas/${id}`, {
      nombre,
      columnas: [...columnas, { encabezado: "Autor", destino: { campo: "autor" } }],
    });
    expect(cambio.status).toBe(200);
    expect((await auditoriaDe("plantilla_mapeo", id)).map((r) => r.operacion)).toEqual(["crear", "editar"]);
    const mala = await admin.pedir("POST", "/api/importacion/plantillas", {
      nombre: `${nombre} 2`,
      columnas: [{ encabezado: "X", destino: { campo: "no_existe" } }],
    });
    expect(mala.status).toBe(400);
  });
});
