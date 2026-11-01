// Pruebas de `vocabularios`. Cada escritura verifica su registro de auditoría (D-17). Las piezas todavía no escriben
// asignaciones de términos (llegan con `piezas`), así que las pruebas de uso y de normalización las insertan directo.
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;
let consulta: Sesion;

beforeAll(async () => {
  [admin, catalogador, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("consulta"),
  ]);
});

const idDe = async (res: Response) => {
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
};

const nuevoTesauro = async () =>
  idDe(await admin.pedir("POST", "/api/vocabularios/tesauros", { nombre: `Tesauro ${azar()}`, fuente: "propio" }));

const nuevoTermino = async (tesauroId: number, etiqueta: string, cambios: Record<string, unknown> = {}) =>
  idDe(
    await admin.pedir("POST", `/api/vocabularios/tesauros/${tesauroId}/terminos`, {
      etiqueta,
      padreId: null,
      sinonimos: [],
      ...cambios,
    }),
  );

const datosTermino = (etiqueta: string, cambios: Record<string, unknown> = {}) => ({
  etiqueta,
  padreId: null,
  sinonimos: [],
  ...cambios,
});

/** Una pieza con un valor histórico en un campo de tesauro, como dejará la importación. */
async function piezaConValor(campoId: number, valor: string, terminoId: number | null = null) {
  const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: `Pieza ${azar()}`, identificadores: [] });
  const piezaId = ((await res.json()) as { id: number }).id;
  await pool.query(
    `insert into asignacion_termino (pieza_id, campo_id, termino_id, valor_original, asignado_en)
     values ($1, $2, $3, $4, case when $3::bigint is null then null else now() end)`,
    [piezaId, campoId, terminoId, valor],
  );
  return piezaId;
}

/** Un campo de término nuevo, asociado al tesauro. */
async function campoDeTesauro(tesauroId: number) {
  const res = await admin.pedir("POST", "/api/configuracion/campos", {
    etiqueta: `Material ${azar()}`,
    tipo: "termino",
    grupo: "Catalogación",
    tesauroId,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

describe("vocabularios: tesauros (RF-15)", () => {
  it("el administrador crea un tesauro y lo edita; los dos cambios quedan auditados", async () => {
    const id = await nuevoTesauro();
    const res = await admin.pedir("PUT", `/api/vocabularios/tesauros/${id}`, {
      nombre: `Materiales ${azar()}`,
      fuente: "externo",
      version: "2024",
    });
    expect(res.status).toBe(200);
    const registros = await auditoriaDe("tesauro", id);
    expect(registros.map((r) => r.operacion)).toEqual(["crear", "editar"]);
    expect(registros[1]).toMatchObject({ valor_anterior: { fuente: "propio" }, valor_nuevo: { fuente: "externo" } });
  });

  it("queda disponible para asociarlo a un campo de la ficha", async () => {
    const id = await nuevoTesauro();
    const campoId = await campoDeTesauro(id);
    const campos = (await (await consulta.pedir("GET", "/api/configuracion/campos")).json()) as {
      id: number;
      tesauroId: number | null;
    }[];
    expect(campos.find((c) => c.id === campoId)?.tesauroId).toBe(id);
  });

  it("un nombre repetido da 409, y sin permiso de configuración, 403", async () => {
    const nombre = `Rep ${azar()}`;
    await idDe(await admin.pedir("POST", "/api/vocabularios/tesauros", { nombre, fuente: "propio" }));
    expect((await admin.pedir("POST", "/api/vocabularios/tesauros", { nombre, fuente: "propio" })).status).toBe(409);
    expect(
      (await catalogador.pedir("POST", "/api/vocabularios/tesauros", { nombre: "X", fuente: "propio" })).status,
    ).toBe(403);
  });

  it("un campo de término no acepta un tesauro inactivo", async () => {
    const id = await nuevoTesauro();
    await admin.pedir("POST", `/api/vocabularios/tesauros/${id}/estado`, { activo: false });
    const res = await admin.pedir("POST", "/api/configuracion/campos", {
      etiqueta: `Campo ${azar()}`,
      tipo: "termino",
      grupo: "G",
      tesauroId: id,
    });
    expect(res.status).toBe(422);
    expect((await auditoriaDe("tesauro", id)).map((r) => r.operacion)).toEqual(["crear", "desactivar"]);
  });

  it("un campo cuyo tesauro se desactivó después se sigue pudiendo ajustar", async () => {
    const id = await nuevoTesauro();
    const campoId = await campoDeTesauro(id);
    await admin.pedir("POST", `/api/vocabularios/tesauros/${id}/estado`, { activo: false });
    const res = await admin.pedir("PATCH", `/api/configuracion/campos/${campoId}`, {
      tesauroId: id,
      obligatorio: true,
    });
    expect(res.status).toBe(200);
  });

  it("los términos de un tesauro que no existe dan 404", async () => {
    expect((await consulta.pedir("GET", "/api/vocabularios/tesauros/999999999/terminos")).status).toBe(404);
    expect((await consulta.pedir("GET", "/api/vocabularios/tesauros/999999999/buscar?q=a")).status).toBe(404);
  });
});

describe("vocabularios: términos jerárquicos (RF-16)", () => {
  it("un término tiene padre, varios hijos y varios sinónimos", async () => {
    const tesauro = await nuevoTesauro();
    const ceramica = await nuevoTermino(tesauro, "Cerámica", { sinonimos: ["Alfarería", "Barro cocido"] });
    await nuevoTermino(tesauro, "Loza", { padreId: ceramica });
    await nuevoTermino(tesauro, "Arcilla cocida", { padreId: ceramica, sinonimos: ["Terracota"] });

    const raiz = (await (await consulta.pedir("GET", `/api/vocabularios/tesauros/${tesauro}/terminos`)).json()) as {
      id: number;
      sinonimos: string[];
      especificos: number;
    }[];
    expect(raiz).toMatchObject([{ id: ceramica, sinonimos: ["Alfarería", "Barro cocido"], especificos: 2 }]);
    const hijos = (await (
      await consulta.pedir("GET", `/api/vocabularios/tesauros/${tesauro}/terminos?padreId=${ceramica}`)
    ).json()) as { etiqueta: string }[];
    expect(hijos.map((h) => h.etiqueta)).toEqual(["Arcilla cocida", "Loza"]);
    expect(await auditoriaDe("termino", ceramica)).toMatchObject([{ operacion: "crear", usuario_id: admin.id }]);
  });

  it("no permite relaciones circulares", async () => {
    const tesauro = await nuevoTesauro();
    const a = await nuevoTermino(tesauro, "A");
    const b = await nuevoTermino(tesauro, "B", { padreId: a });
    const c = await nuevoTermino(tesauro, "C", { padreId: b });
    const ciclo = await admin.pedir("PUT", `/api/vocabularios/terminos/${a}`, datosTermino("A", { padreId: c }));
    expect(ciclo.status).toBe(422);
    const propio = await admin.pedir("PUT", `/api/vocabularios/terminos/${a}`, datosTermino("A", { padreId: a }));
    expect(propio.status).toBe(422);
    expect((await auditoriaDe("termino", a)).map((r) => r.operacion)).toEqual(["crear"]);
  });

  it("el genérico tiene que ser del mismo tesauro", async () => {
    const [uno, otro] = [await nuevoTesauro(), await nuevoTesauro()];
    const ajeno = await nuevoTermino(otro, "Ajeno");
    const res = await admin.pedir(
      "POST",
      `/api/vocabularios/tesauros/${uno}/terminos`,
      datosTermino("X", { padreId: ajeno }),
    );
    expect(res.status).toBe(422);
  });

  it("un término o un sinónimo no se repite en el tesauro, aunque cambien las tildes", async () => {
    const tesauro = await nuevoTesauro();
    await nuevoTermino(tesauro, "Cerámica", { sinonimos: ["Alfarería"] });
    const etiqueta = await admin.pedir(
      "POST",
      `/api/vocabularios/tesauros/${tesauro}/terminos`,
      datosTermino("CERAMICA"),
    );
    expect(etiqueta.status).toBe(409);
    const sinonimo = await admin.pedir(
      "POST",
      `/api/vocabularios/tesauros/${tesauro}/terminos`,
      datosTermino("Barro", { sinonimos: ["alfareria"] }),
    );
    expect(sinonimo.status).toBe(409);
    const preferidoComoSinonimo = await admin.pedir(
      "POST",
      `/api/vocabularios/tesauros/${tesauro}/terminos`,
      datosTermino("Alfarería"),
    );
    expect(preferidoComoSinonimo.status).toBe(409);
  });

  it("editar audita solo lo que cambió, y si nada cambió no audita", async () => {
    const tesauro = await nuevoTesauro();
    const id = await nuevoTermino(tesauro, "Mate", { sinonimos: ["Poro", "Calabaza"] });
    await admin.pedir(
      "PUT",
      `/api/vocabularios/terminos/${id}`,
      datosTermino("Mate", { sinonimos: ["Calabaza", "Poro"] }),
    );
    expect((await auditoriaDe("termino", id)).map((r) => r.operacion)).toEqual(["crear"]);
    await admin.pedir(
      "PUT",
      `/api/vocabularios/terminos/${id}`,
      datosTermino("Mate", { sinonimos: ["Poro"], notaAlcance: "Fruto seco" }),
    );
    expect((await auditoriaDe("termino", id)).at(-1)).toMatchObject({
      operacion: "editar",
      valor_anterior: { notaAlcance: null, sinonimos: ["Calabaza", "Poro"] },
      valor_nuevo: { notaAlcance: "Fruto seco", sinonimos: ["Poro"] },
    });
  });
});

describe("vocabularios: autocompletado (RF-19)", () => {
  it("si se escribe un sinónimo, propone el término preferido con su ruta", async () => {
    const tesauro = await nuevoTesauro();
    const textil = await nuevoTermino(tesauro, "Textil");
    const lana = await nuevoTermino(tesauro, "Lana de alpaca", { padreId: textil, sinonimos: ["Fibra de alpaca"] });
    const res = await catalogador.pedir("GET", `/api/vocabularios/tesauros/${tesauro}/buscar?q=fibra`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        id: lana,
        etiqueta: "Lana de alpaca",
        sinonimo: "Fibra de alpaca",
        ruta: ["Textil", "Lana de alpaca"],
        activo: true,
      },
    ]);
  });

  it("ignora tildes, pone primero lo que empieza igual y no ofrece los inactivos", async () => {
    const tesauro = await nuevoTesauro();
    const ceramica = await nuevoTermino(tesauro, "Cerámica");
    const loza = await nuevoTermino(tesauro, "Loza cerámica");
    const viejo = await nuevoTermino(tesauro, "Cerámica vieja");
    await admin.pedir("POST", `/api/vocabularios/terminos/${viejo}/estado`, { activo: false });
    const encontrados = (await (
      await catalogador.pedir("GET", `/api/vocabularios/tesauros/${tesauro}/buscar?q=CERAMICA`)
    ).json()) as { id: number }[];
    expect(encontrados.map((t) => t.id)).toEqual([ceramica, loza]);
  });

  it("un comodín de SQL se busca como texto", async () => {
    const tesauro = await nuevoTesauro();
    await nuevoTermino(tesauro, "Cerámica");
    const res = await catalogador.pedir("GET", `/api/vocabularios/tesauros/${tesauro}/buscar?q=%25`);
    expect(await res.json()).toEqual([]);
  });
});

describe("vocabularios: términos en uso (RF-20)", () => {
  it("uno en uso no se elimina, pero se desactiva y sigue en la ficha", async () => {
    const tesauro = await nuevoTesauro();
    const campoId = await campoDeTesauro(tesauro);
    const id = await nuevoTermino(tesauro, "Plata");
    await piezaConValor(campoId, "plata", id);

    expect((await admin.pedir("DELETE", `/api/vocabularios/terminos/${id}`)).status).toBe(409);
    expect((await admin.pedir("POST", `/api/vocabularios/terminos/${id}/estado`, { activo: false })).status).toBe(200);
    const { rows } = await pool.query(`select count(*)::int as n from asignacion_termino where termino_id = $1`, [id]);
    expect(rows[0]).toEqual({ n: 1 });
    expect((await auditoriaDe("termino", id)).map((r) => r.operacion)).toEqual(["crear", "desactivar"]);
  });

  it("uno que nadie usa se elimina y queda auditado con su valor anterior", async () => {
    const tesauro = await nuevoTesauro();
    const id = await nuevoTermino(tesauro, "Totora", { sinonimos: ["Junco"] });
    expect((await admin.pedir("DELETE", `/api/vocabularios/terminos/${id}`)).status).toBe(200);
    expect((await auditoriaDe("termino", id)).at(-1)).toMatchObject({
      operacion: "eliminar",
      valor_anterior: { etiqueta: "Totora", sinonimos: ["Junco"] },
    });
    // El sinónimo quedó libre.
    await nuevoTermino(tesauro, "Junco");
  });

  it("uno con términos específicos no se elimina", async () => {
    const tesauro = await nuevoTesauro();
    const padre = await nuevoTermino(tesauro, "Metal");
    await nuevoTermino(tesauro, "Plata", { padreId: padre });
    expect((await admin.pedir("DELETE", `/api/vocabularios/terminos/${padre}`)).status).toBe(409);
  });
});

describe("vocabularios: diccionarios (RF-18)", () => {
  it("precarga los diccionarios de RF-18 y los estados de la pieza", async () => {
    const diccionarios = (await (await consulta.pedir("GET", "/api/vocabularios/diccionarios")).json()) as {
      clave: string;
      valores: { etiqueta: string }[];
    }[];
    expect(diccionarios.map((d) => d.clave)).toEqual(
      expect.arrayContaining(["estado_pieza", "estado_conservacion", "clasificacion", "forma_adquisicion"]),
    );
    expect(diccionarios.find((d) => d.clave === "estado_pieza")?.valores.map((v) => v.etiqueta)).toEqual([
      "Exhibido",
      "Almacenado",
      "En mantenimiento",
    ]);
  });

  it("el administrador agrega, renombra y desactiva valores, y queda auditado", async () => {
    const dic = await idDe(await admin.pedir("POST", "/api/vocabularios/diccionarios", { nombre: `Lista ${azar()}` }));
    const valor = await idDe(
      await admin.pedir("POST", `/api/vocabularios/diccionarios/${dic}/valores`, { etiqueta: "Bueno" }),
    );
    expect((await admin.pedir("PUT", `/api/vocabularios/valores/${valor}`, { etiqueta: "Muy bueno" })).status).toBe(
      200,
    );
    expect((await admin.pedir("POST", `/api/vocabularios/valores/${valor}/estado`, { activo: false })).status).toBe(
      200,
    );
    expect((await auditoriaDe("valor_diccionario", valor)).map((r) => r.operacion)).toEqual([
      "crear",
      "editar",
      "desactivar",
    ]);
    expect(await auditoriaDe("diccionario", dic)).toMatchObject([{ operacion: "crear" }]);
  });

  it("un valor repetido da 409 y sin permiso, 403", async () => {
    const dic = await idDe(await admin.pedir("POST", "/api/vocabularios/diccionarios", { nombre: `Lista ${azar()}` }));
    await idDe(await admin.pedir("POST", `/api/vocabularios/diccionarios/${dic}/valores`, { etiqueta: "Regular" }));
    expect(
      (await admin.pedir("POST", `/api/vocabularios/diccionarios/${dic}/valores`, { etiqueta: "regular" })).status,
    ).toBe(409);
    expect(
      (await catalogador.pedir("POST", `/api/vocabularios/diccionarios/${dic}/valores`, { etiqueta: "Malo" })).status,
    ).toBe(403);
  });
});

describe("vocabularios: normalización de valores históricos (RF-21)", () => {
  it("lista los valores sin término, sugiere el que coincide y asigna en lote conservando el original", async () => {
    const tesauro = await nuevoTesauro();
    const campoId = await campoDeTesauro(tesauro);
    const ceramica = await nuevoTermino(tesauro, "Cerámica", { sinonimos: ["Barro cocido"] });
    const [p1, p2, p3] = [
      await piezaConValor(campoId, "ceramica"),
      await piezaConValor(campoId, "Barro cocido"),
      await piezaConValor(campoId, "barro cocido de Pucará"),
    ];

    const lista = (await (
      await catalogador.pedir("GET", `/api/vocabularios/normalizacion?campoId=${campoId}`)
    ).json()) as {
      total: number;
      items: { valor: string; sugerido: { id: number } | null }[];
    };
    expect(lista.total).toBe(3);
    expect(lista.items.find((v) => v.valor === "ceramica")?.sugerido?.id).toBe(ceramica);
    expect(lista.items.find((v) => v.valor === "Barro cocido")?.sugerido?.id).toBe(ceramica);
    expect(lista.items.find((v) => v.valor === "barro cocido de Pucará")?.sugerido).toBeNull();

    const res = await catalogador.pedir("POST", "/api/vocabularios/normalizacion", {
      campoId,
      terminoId: ceramica,
      valores: ["ceramica", "Barro cocido"],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ piezas: 2 });

    const { rows } = await pool.query(
      `select pieza_id, termino_id, valor_original from asignacion_termino where campo_id = $1 order by pieza_id`,
      [campoId],
    );
    expect(rows).toEqual([
      { pieza_id: p1, termino_id: ceramica, valor_original: "ceramica" },
      { pieza_id: p2, termino_id: ceramica, valor_original: "Barro cocido" },
      { pieza_id: p3, termino_id: null, valor_original: "barro cocido de Pucará" },
    ]);
    expect((await auditoriaDe("pieza", p1)).at(-1)).toMatchObject({
      operacion: "normalizar",
      usuario_id: catalogador.id,
      valor_nuevo: { terminoId: ceramica, valorOriginal: ["ceramica"] },
    });
  });

  it("no asigna un término de otro tesauro ni uno inactivo", async () => {
    const [tesauro, otro] = [await nuevoTesauro(), await nuevoTesauro()];
    const campoId = await campoDeTesauro(tesauro);
    await piezaConValor(campoId, "madera");
    const ajeno = await nuevoTermino(otro, "Madera");
    const inactivo = await nuevoTermino(tesauro, "Madera");
    await admin.pedir("POST", `/api/vocabularios/terminos/${inactivo}/estado`, { activo: false });
    for (const terminoId of [ajeno, inactivo]) {
      const res = await catalogador.pedir("POST", "/api/vocabularios/normalizacion", {
        campoId,
        terminoId,
        valores: ["madera"],
      });
      expect(res.status).toBe(422);
    }
  });

  it("valores que ya no están pendientes dan 409, y sin permiso de editar piezas, 403", async () => {
    const tesauro = await nuevoTesauro();
    const campoId = await campoDeTesauro(tesauro);
    const termino = await nuevoTermino(tesauro, "Lana");
    const datos = { campoId, terminoId: termino, valores: ["no-existe"] };
    expect((await catalogador.pedir("POST", "/api/vocabularios/normalizacion", datos)).status).toBe(409);
    expect((await consulta.pedir("POST", "/api/vocabularios/normalizacion", datos)).status).toBe(403);
    expect((await consulta.pedir("GET", `/api/vocabularios/normalizacion?campoId=${campoId}`)).status).toBe(403);
  });

  it("no cambia el tesauro de un campo que ya tiene términos asignados", async () => {
    const [tesauro, otro] = [await nuevoTesauro(), await nuevoTesauro()];
    const campoId = await campoDeTesauro(tesauro);
    const termino = await nuevoTermino(tesauro, "Oro");
    await piezaConValor(campoId, "oro", termino);
    const res = await admin.pedir("PATCH", `/api/configuracion/campos/${campoId}`, { tesauroId: otro });
    expect(res.status).toBe(409);
  });

  it("no normaliza los valores de un campo inactivo", async () => {
    const tesauro = await nuevoTesauro();
    const campoId = await campoDeTesauro(tesauro);
    const termino = await nuevoTermino(tesauro, "Cobre");
    await piezaConValor(campoId, "cobre");
    await admin.pedir("POST", `/api/configuracion/campos/${campoId}/estado`, { activo: false });
    expect((await catalogador.pedir("GET", `/api/vocabularios/normalizacion?campoId=${campoId}`)).status).toBe(422);
    const res = await catalogador.pedir("POST", "/api/vocabularios/normalizacion", {
      campoId,
      terminoId: termino,
      valores: ["cobre"],
    });
    expect(res.status).toBe(422);
  });

  it("pagina los valores pendientes y cuenta el total", async () => {
    const tesauro = await nuevoTesauro();
    const campoId = await campoDeTesauro(tesauro);
    for (const valor of ["a", "b", "c"]) await piezaConValor(campoId, valor);
    const res = await catalogador.pedir("GET", `/api/vocabularios/normalizacion?campoId=${campoId}&tamano=2&pagina=2`);
    expect(await res.json()).toEqual({ total: 3, items: [{ valor: "c", piezas: 1, sugerido: null }] });
  });
});
