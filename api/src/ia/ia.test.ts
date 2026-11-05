// Pruebas de la IA (RIA-01, RIA-02) con el proveedor simulado: sin red, sin cuota y sin datos afuera (RNF-18).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";
import { textosDePiezas } from "./indice";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;
let consulta: Sesion;
const marca = azar();

const entorno = { habilitada: process.env.IA_HABILITADA, proveedor: process.env.IA_PROVEEDOR };
const habilitar = (si: boolean) => {
  process.env.IA_HABILITADA = si ? "si" : "no";
  process.env.IA_PROVEEDOR = "simulado";
};

async function pieza(denominacion: string, extra: Record<string, unknown> = {}, quien = catalogador) {
  const res = await quien.pedir("POST", "/api/piezas", { denominacion, identificadores: [], ...extra });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** Actualiza el índice hasta que no queden pendientes. */
async function indexar() {
  for (;;) {
    const res = await admin.pedir("POST", "/api/ia/indice");
    expect(res.status, await res.clone().text()).toBe(200);
    if (((await res.json()) as { pendientes: number }).pendientes === 0) return;
  }
}

beforeAll(async () => {
  [admin, catalogador, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("consulta"),
  ]);
  habilitar(true);
});

afterAll(() => {
  process.env.IA_HABILITADA = entorno.habilitada;
  process.env.IA_PROVEEDOR = entorno.proveedor;
});

describe("ia: fuera del núcleo (RNF-16)", () => {
  it("sin habilitar responde 503 y la búsqueda normal sigue funcionando", async () => {
    habilitar(false);
    try {
      expect((await consulta.pedir("GET", "/api/ia/busqueda?q=máscara de diablo")).status).toBe(503);
      const sesion = (await (await consulta.pedir("GET", "/api/sesion")).json()) as { ia: boolean };
      expect(sesion.ia).toBe(false);
      expect((await consulta.pedir("GET", "/api/consulta/piezas")).status).toBe(200);
    } finally {
      habilitar(true);
    }
  });
});

describe("ia: búsqueda semántica (RIA-02)", () => {
  it("encuentra por significado las piezas indexadas que el usuario puede ver, sin las bajas", async () => {
    const mascara = await pieza(`Máscara de diablo danzante ${marca}`, {
      valores: { descripcion: "Usada en la diablada de Puno" },
    });
    const retablo = await pieza(`Retablo ayacuchano ${marca}`, {
      valores: { descripcion: "Escena del nacimiento en madera" },
    });
    const baja = await pieza(`Máscara de diablo retirada ${marca}`);
    await admin.pedir("POST", `/api/piezas/${baja}/baja`, { motivo: "Prueba de baja" });
    await indexar();

    const res = await consulta.pedir(
      "GET",
      `/api/ia/busqueda?q=${encodeURIComponent(`diablada de Puno ${marca}`)}&limite=50`,
    );
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: { id: number; similitud: number }[] };
    const ids = items.map((i) => i.id);
    expect(ids).toContain(mascara);
    expect(ids).not.toContain(baja);
    expect(ids.indexOf(mascara)).toBeLessThan(ids.indexOf(retablo) === -1 ? Infinity : ids.indexOf(retablo));
  });

  it("una pieza editada queda pendiente hasta volver a indexar", async () => {
    const id = await pieza(`Mate burilado ${marca}`);
    await indexar();
    await catalogador.pedir("PATCH", `/api/piezas/${id}`, { valores: { descripcion: "Con escenas de cosecha" } });
    const estado = (await (await admin.pedir("GET", "/api/ia/indice")).json()) as { pendientes: number };
    expect(estado.pendientes).toBeGreaterThan(0);
    await indexar();
    const { rows } = await pool.query(`select 1 from embedding_pieza where pieza_id = $1`, [id]);
    expect(rows).toHaveLength(1);
    const { rows: auditoria } = await pool.query<{ valor_nuevo: { piezas: number[] } }>(
      `select valor_nuevo from auditoria where entidad = 'embedding_pieza' and usuario_id = $1 order by id desc limit 1`,
      [admin.id],
    );
    expect(auditoria[0]!.valor_nuevo.piezas).toContain(id);
  });

  it("el texto del embedding no lleva un campo que algún rol tiene oculto (RF-57)", async () => {
    // Un campo propio de la prueba: otras pruebas pueden tener ya ocultos los campos de la semilla.
    const campo = await admin.pedir("POST", "/api/configuracion/campos", {
      grupo: "Catalogación",
      etiqueta: `Nota reservada ${marca}`,
      tipo: "texto",
    });
    const { clave } = (await campo.json()) as { clave: string };
    const id = await pieza(`Cerámica ${marca}`, {
      valores: { [clave]: "Dato oculto sintético", descripcion: "Vasija" },
    });
    const rol = await admin.pedir("POST", "/api/acceso/roles", {
      nombre: `Sin nota ${azar()}`,
      permisos: ["consulta:ver"],
    });
    const { id: rolId } = (await rol.json()) as { id: number };
    await indexar();
    expect((await textosDePiezas([id])).get(id)).toContain("Dato oculto sintético");
    await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: [clave] });
    try {
      const texto = (await textosDePiezas([id])).get(id)!;
      expect(texto).toContain("Vasija");
      expect(texto).not.toContain("Dato oculto sintético");
      // Los vectores calculados con la nota dejan de usarse hasta recalcularlos.
      const estado = (await (await admin.pedir("GET", "/api/ia/indice")).json()) as { pendientes: number };
      expect(estado.pendientes).toBeGreaterThan(0);
      const busqueda = await consulta.pedir("GET", `/api/ia/busqueda?q=${encodeURIComponent(`Cerámica ${marca}`)}`);
      expect(((await busqueda.json()) as { items: unknown[] }).items).toEqual([]);
      await indexar();
      const { rows } = await pool.query<{ huella: string }>(`select huella from embedding_pieza where pieza_id = $1`, [
        id,
      ]);
      expect(rows[0]!.huella).toBe(createHash("md5").update(texto).digest("hex"));
    } finally {
      await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: [] });
    }
  });

  it("actualizar el índice pide configuracion:editar", async () => {
    expect((await catalogador.pedir("POST", "/api/ia/indice")).status).toBe(403);
  });
});

describe("ia: extracción desde texto libre (RIA-01)", () => {
  it("propone valores con su frase de origen y el valor actual, mapeados a la lista, sin guardar nada", async () => {
    const dicc = await pool.query<{ id: number }>(
      `select id::int from diccionario where clave = 'estado_conservacion'`,
    );
    const etiqueta = `Bueno ${marca}`;
    const valor = await admin.pedir("POST", `/api/vocabularios/diccionarios/${dicc.rows[0]!.id}/valores`, { etiqueta });
    const { id: valorId } = (await valor.json()) as { id: number };
    const id = await pieza(`Retablo para extraer ${marca}`, { valores: { autor: "Taller anterior" } });
    const antes = await pool.query(`select valores, modificado_en from pieza where id = $1`, [id]);

    const res = await catalogador.pedir("POST", `/api/ia/piezas/${id}/extraccion`, {
      texto: `Autor: Taller Jiménez. Estado de conservación: ${etiqueta}. Época: siglo XX.`,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { propuestas } = (await res.json()) as {
      propuestas: { clave: string; valor: unknown; actual: string | null; fuente: string; aplicable: boolean }[];
    };
    expect(propuestas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clave: "autor",
          valor: "Taller Jiménez",
          actual: "Taller anterior",
          aplicable: true,
        }),
        expect.objectContaining({ clave: "estado_conservacion", valor: valorId, actual: null }),
        expect.objectContaining({ clave: "epoca", valor: "siglo XX" }),
      ]),
    );
    expect(propuestas.find((p) => p.clave === "autor")!.fuente).toBe("Autor: Taller Jiménez");
    const despues = await pool.query(`select valores, modificado_en from pieza where id = $1`, [id]);
    expect(despues.rows[0]).toEqual(antes.rows[0]);
  });

  it("no propone un término que la pieza ya tiene, aunque tenga otros", async () => {
    const tesauro = await admin.pedir("POST", "/api/vocabularios/tesauros", {
      nombre: `Técnicas ${marca}`,
      fuente: "propio",
    });
    const tesauroId = ((await tesauro.json()) as { id: number }).id;
    const termino = async (etiqueta: string) =>
      (
        (await (
          await admin.pedir("POST", `/api/vocabularios/tesauros/${tesauroId}/terminos`, {
            etiqueta,
            padreId: null,
            sinonimos: [],
          })
        ).json()) as { id: number }
      ).id;
    const [tallado, pintado] = [await termino(`Tallado ${marca}`), await termino(`Pintado ${marca}`)];
    const etiqueta = `Técnica ${marca}`;
    const campo = await admin.pedir("POST", "/api/configuracion/campos", {
      grupo: "Catalogación",
      etiqueta,
      tipo: "termino",
      tesauroId,
    });
    const { clave } = (await campo.json()) as { clave: string };
    const id = await pieza(`Máscara con técnica ${marca}`, { valores: { [clave]: [tallado, pintado] } });

    const res = await catalogador.pedir("POST", `/api/ia/piezas/${id}/extraccion`, {
      texto: `${etiqueta}: Tallado ${marca}. Época: siglo XIX.`,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { propuestas } = (await res.json()) as { propuestas: { clave: string; valor: unknown }[] };
    expect(propuestas.map((p) => p.clave)).not.toContain(clave);
    expect(propuestas).toEqual(
      expect.arrayContaining([expect.objectContaining({ clave: "epoca", valor: "siglo XIX" })]),
    );
  });

  it("valida el texto y pide piezas:editar", async () => {
    const id = await pieza(`Para validar ${marca}`);
    expect((await catalogador.pedir("POST", `/api/ia/piezas/${id}/extraccion`, { texto: "corto" })).status).toBe(400);
    expect(
      (await consulta.pedir("POST", `/api/ia/piezas/${id}/extraccion`, { texto: "Un texto suficientemente largo" }))
        .status,
    ).toBe(403);
  });
});
