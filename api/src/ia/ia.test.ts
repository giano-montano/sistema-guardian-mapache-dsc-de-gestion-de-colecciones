// Pruebas de la IA (RIA-01, RIA-02) con el proveedor simulado: sin red, sin cuota y sin datos afuera (RNF-18).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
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

  it("respeta los filtros de la lista y descarta lo que se parece menos que el mínimo (EI-01)", async () => {
    const res = await admin.pedir("POST", "/api/colecciones", { nombre: `Danzas ${marca}` });
    const coleccionId = ((await res.json()) as { id: number }).id;
    const enColeccion = await pieza(`Máscara de diablo en colección ${marca}`, {
      coleccionId,
      valores: { descripcion: "Usada en la diablada" },
    });
    const fuera = await pieza(`Máscara de diablo sin colección ${marca}`, {
      valores: { descripcion: "Usada en la diablada" },
    });
    await indexar();
    const buscar = async (consultaQ: string) => {
      const r = await consulta.pedir(
        "GET",
        `/api/ia/busqueda?q=${encodeURIComponent(`diablada ${marca}`)}&${consultaQ}`,
      );
      expect(r.status, await r.clone().text()).toBe(200);
      return ((await r.json()) as { items: { id: number }[] }).items.map((i) => i.id);
    };

    const todas = await buscar("limite=50");
    expect(todas).toEqual(expect.arrayContaining([enColeccion, fuera]));
    // El filtro de colección es el de la lista de piezas: solo las de esa colección.
    const filtradas = await buscar(`limite=50&coleccionId=${coleccionId}`);
    expect(filtradas).toContain(enColeccion);
    expect(filtradas).not.toContain(fuera);
    // Con un mínimo imposible no queda nada, y las demás peticiones no cambian (sin mínimo no se descarta).
    expect(await buscar("limite=50&minimo=1")).toEqual([]);
    expect((await buscar("limite=50&minimo=0")).length).toBe(todas.length);
    // Un mínimo fuera de rango se rechaza como cualquier parámetro inválido de la API.
    expect((await consulta.pedir("GET", "/api/ia/busqueda?q=diablada&minimo=2")).status).toBe(400);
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

describe("ia: el índice se mantiene solo (EI-03)", () => {
  const filasDe = async (id: number) =>
    (
      await pool.query<{ huella: string; version: string }>(
        `select huella, version::text from embedding_pieza where pieza_id = $1`,
        [id],
      )
    ).rows;
  const auditoriasDelUsuario = async (usuarioId: string) =>
    Number(
      (
        await pool.query<{ n: string }>(
          `select count(*) as n from auditoria where entidad = 'embedding_pieza' and usuario_id = $1`,
          [usuarioId],
        )
      ).rows[0]!.n,
    );

  it("indexa solo la pieza guardada y la deja disponible en la búsqueda", async () => {
    const id = await pieza(`Tejido de Taquile ${marca}`, {
      valores: { descripcion: "Chullo con motivos geométricos" },
    });
    expect(await filasDe(id)).toHaveLength(0);

    const res = await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ indexada: true });
    expect(await filasDe(id)).toHaveLength(1);

    const busqueda = await consulta.pedir(
      "GET",
      `/api/ia/busqueda?q=${encodeURIComponent(`Tejido de Taquile ${marca}`)}&limite=50`,
    );
    const { items } = (await busqueda.json()) as { items: { id: number }[] };
    expect(items.map((i) => i.id)).toContain(id);
  });

  it("audita el vector nuevo en la misma transacción y no repite el trabajo si nada cambió", async () => {
    const id = await pieza(`Keru ceremonial ${marca}`);
    await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    const antes = await filasDe(id);
    const auditorias = await auditoriasDelUsuario(catalogador.id);
    const registro = await pool.query<{ valor_nuevo: { piezas: number[] } }>(
      `select valor_nuevo from auditoria where entidad = 'embedding_pieza' and usuario_id = $1 order by id desc limit 1`,
      [catalogador.id],
    );
    expect(registro.rows[0]!.valor_nuevo.piezas).toEqual([id]);
    // La auditoría de una sola pieza se puede filtrar por ella.
    expect((await auditoriaDe("embedding_pieza", id)).length).toBe(1);

    const otra = await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    expect(await otra.json()).toEqual({ indexada: true });
    expect(await filasDe(id)).toEqual(antes);
    expect(await auditoriasDelUsuario(catalogador.id)).toBe(auditorias);
  });

  it("vuelve a calcular el vector de una pieza editada y cambia solo ese", async () => {
    const id = await pieza(`Mate burilado de Huancayo ${marca}`);
    await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    const [antes] = await filasDe(id);
    await catalogador.pedir("PATCH", `/api/piezas/${id}`, { valores: { descripcion: "Con escenas de cosecha" } });
    await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    const [despues] = await filasDe(id);
    expect(despues!.huella).not.toBe(antes!.huella);
    expect(despues!.version).not.toBe(antes!.version);
  });

  it("una pieza que no existe es 404", async () => {
    expect((await catalogador.pedir("POST", "/api/ia/piezas/2147483000/indice")).status).toBe(404);
  });

  it("no indexa una pieza dada de baja", async () => {
    const id = await pieza(`Pieza retirada ${marca}`);
    await admin.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Prueba de baja" });
    const res = await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    expect(await res.json()).toEqual({ indexada: false });
    expect(await filasDe(id)).toHaveLength(0);
  });

  it("pide piezas:editar y responde 503 si la IA no está habilitada", async () => {
    const id = await pieza(`Vasija chancay ${marca}`);
    expect((await consulta.pedir("POST", `/api/ia/piezas/${id}/indice`)).status).toBe(403);
    habilitar(false);
    try {
      expect((await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`)).status).toBe(503);
      // Guardar sigue funcionando sin la IA: el índice no es parte de guardar.
      expect(
        (await catalogador.pedir("PATCH", `/api/piezas/${id}`, { valores: { descripcion: "Sin IA" } })).status,
      ).toBe(200);
    } finally {
      habilitar(true);
    }
  });
});

describe("ia: piezas parecidas en la ficha (EI-02)", () => {
  type Parecidas = { items: { id: number; similitud: number; miniatura: string | null }[]; pendiente: boolean };
  const parecidas = async (quien: Sesion, id: number, consultaQ = "limite=10&minimo=0") => {
    const res = await quien.pedir("GET", `/api/ia/piezas/${id}/parecidas?${consultaQ}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Parecidas;
  };

  it("trae las más cercanas, ordenadas, sin la propia pieza ni las dadas de baja", async () => {
    const base = await pieza(`Máscara de diablo danzante ${marca}`, {
      valores: { descripcion: "Usada en la diablada de Puno" },
    });
    const parecida = await pieza(`Máscara de diablo de Oruro ${marca}`, {
      valores: { descripcion: "Usada en la diablada de Oruro" },
    });
    const lejana = await pieza(`Retablo ayacuchano ${marca}`, {
      valores: { descripcion: "Escena del nacimiento en madera" },
    });
    const baja = await pieza(`Máscara de diablo retirada ${marca}`, {
      valores: { descripcion: "Usada en la diablada de Puno" },
    });
    await admin.pedir("POST", `/api/piezas/${baja}/baja`, { motivo: "Prueba de baja" });
    await indexar();

    const { items, pendiente } = await parecidas(consulta, base);
    const ids = items.map((i) => i.id);
    expect(pendiente).toBe(false);
    expect(ids).not.toContain(base);
    expect(ids).not.toContain(baja);
    expect(ids).toContain(parecida);
    expect(ids.indexOf(parecida)).toBeLessThan(ids.indexOf(lejana) === -1 ? Infinity : ids.indexOf(lejana));
    expect(items.map((i) => i.similitud)).toEqual([...items.map((i) => i.similitud)].sort((a, b) => b - a));
  });

  it("respeta el límite y el parecido mínimo", async () => {
    const base = await pieza(`Vasija mochica ${marca}`, { valores: { descripcion: "Cerámica con asa estribo" } });
    await pieza(`Vasija mochica retrato ${marca}`, { valores: { descripcion: "Cerámica con asa estribo" } });
    await pieza(`Vasija mochica zoomorfa ${marca}`, { valores: { descripcion: "Cerámica con asa estribo" } });
    await indexar();
    expect((await parecidas(consulta, base, "limite=1&minimo=0")).items).toHaveLength(1);
    expect((await parecidas(consulta, base, "limite=10&minimo=1")).items).toEqual([]);
  });

  it("responde pendiente, sin resultados, si la pieza no tiene su vector al día", async () => {
    const id = await pieza(`Pieza sin indexar ${marca}`);
    expect(await parecidas(consulta, id)).toEqual({ items: [], pendiente: true });
    // Indexarla con la ruta de EI-03 la deja lista, y editarla la vuelve a dejar pendiente.
    await catalogador.pedir("POST", `/api/ia/piezas/${id}/indice`);
    expect((await parecidas(consulta, id)).pendiente).toBe(false);
    await catalogador.pedir("PATCH", `/api/piezas/${id}`, { valores: { descripcion: "Cambió" } });
    expect((await parecidas(consulta, id)).pendiente).toBe(true);
  });

  it("una pieza que no existe es 404, una dada de baja no tiene parecidas y sin IA responde 503", async () => {
    expect((await consulta.pedir("GET", "/api/ia/piezas/2147483000/parecidas")).status).toBe(404);
    const baja = await pieza(`Pieza retirada para parecidas ${marca}`);
    await admin.pedir("POST", `/api/piezas/${baja}/baja`, { motivo: "Prueba de baja" });
    // Como en la ficha: para quien no puede restaurarla no existe; quien sí puede, la ve sin parecidas.
    expect((await consulta.pedir("GET", `/api/ia/piezas/${baja}/parecidas`)).status).toBe(404);
    expect(await parecidas(admin, baja)).toEqual({ items: [], pendiente: false });
    habilitar(false);
    try {
      expect((await consulta.pedir("GET", `/api/ia/piezas/${baja}/parecidas`)).status).toBe(503);
    } finally {
      habilitar(true);
    }
  });

  it("valida el límite y el mínimo", async () => {
    const id = await pieza(`Pieza para validar ${marca}`);
    expect((await consulta.pedir("GET", `/api/ia/piezas/${id}/parecidas?limite=0`)).status).toBe(400);
    expect((await consulta.pedir("GET", `/api/ia/piezas/${id}/parecidas?minimo=2`)).status).toBe(400);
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

describe("ia: sugerencias para los campos vacíos (EI-04)", () => {
  type Sugerencias = { propuestas: { clave: string; valor: unknown; fuente: string; actual: string | null }[] };
  const sugerir = async (quien: Sesion, id: number) => {
    const res = await quien.pedir("POST", `/api/ia/piezas/${id}/sugerencias`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Sugerencias;
  };

  it("propone solo para los campos vacíos, con la frase de la ficha, y no guarda nada", async () => {
    const id = await pieza(`Retablo con datos en la descripción ${marca}`, {
      valores: {
        descripcion:
          "Retablo de madera policromada. Autor: Taller Jiménez. Época: siglo XX. Con escenas de la natividad.",
        autor: "Autor ya registrado",
      },
    });
    const antes = await pool.query(`select valores, modificado_en from pieza where id = $1`, [id]);

    const { propuestas } = await sugerir(catalogador, id);
    const claves = propuestas.map((p) => p.clave);
    // El autor ya tiene valor: no se toca. La época está vacía: se propone, con su frase de origen.
    expect(claves).not.toContain("autor");
    expect(propuestas).toEqual(
      expect.arrayContaining([expect.objectContaining({ clave: "epoca", valor: "siglo XX", actual: null })]),
    );
    expect(propuestas.find((p) => p.clave === "epoca")!.fuente).toContain("Época: siglo XX");
    // Los campos de texto largo son la fuente, no el destino.
    expect(claves).not.toContain("descripcion");
    expect(claves).not.toContain("observaciones");
    const despues = await pool.query(`select valores, modificado_en from pieza where id = $1`, [id]);
    expect(despues.rows[0]).toEqual(antes.rows[0]);
  });

  it("con poco texto escrito no propone nada", async () => {
    const id = await pieza(`Pieza casi vacía ${marca}`, { valores: { descripcion: "Autor: X" } });
    expect((await sugerir(catalogador, id)).propuestas).toEqual([]);
  });

  it("no lee las condiciones de uso ni los datos de origen: solo lo que la ficha dice en sus campos de texto", async () => {
    const id = await pieza(`Pieza con datos fuera de la descripción ${marca}`, {
      condicionesUso: "Época: siglo XVII. Autor: Colección privada reservada.",
      valores: { descripcion: "Una descripción larga que no menciona ninguna época concreta ni a ningún autor." },
    });
    expect((await sugerir(catalogador, id)).propuestas).toEqual([]);
  });

  it("pide piezas:editar, responde 404 si la pieza no existe y 503 sin IA", async () => {
    const id = await pieza(`Pieza para permisos de sugerencias ${marca}`);
    expect((await consulta.pedir("POST", `/api/ia/piezas/${id}/sugerencias`)).status).toBe(403);
    expect((await catalogador.pedir("POST", "/api/ia/piezas/2147483000/sugerencias")).status).toBe(404);
    habilitar(false);
    try {
      expect((await catalogador.pedir("POST", `/api/ia/piezas/${id}/sugerencias`)).status).toBe(503);
    } finally {
      habilitar(true);
    }
  });
});

describe("ia: completar la ficha desde lo escrito, con preguntas (EI-06)", () => {
  type Resp = {
    propuestas: { clave: string; valor: unknown; fuente: string }[];
    preguntas: { clave: string; etiqueta: string; pregunta: string }[];
  };
  const completar = async (quien: Sesion, cuerpo: unknown) => {
    const res = await quien.pedir("POST", "/api/ia/ficha/sugerencias", cuerpo);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Resp;
  };
  const texto = "Retablo de madera policromada. Autor: Taller Jiménez. Época: siglo XX. Con escenas de la natividad.";
  const piezasAhora = async () =>
    Number((await pool.query<{ n: string }>(`select count(*) as n from pieza`)).rows[0]!.n);

  it("propone solo para los campos vacíos del formulario, sin pieza guardada y sin guardar nada", async () => {
    const antes = await piezasAhora();
    const dos = await completar(catalogador, { texto, vacios: ["autor", "epoca"] });
    expect(dos.propuestas.map((p) => p.clave).sort()).toEqual(["autor", "epoca"]);
    expect(dos.propuestas.find((p) => p.clave === "epoca")!.fuente).toContain("Época: siglo XX");
    // El autor ya está lleno en el formulario: no se propone.
    const uno = await completar(catalogador, { texto, vacios: ["epoca"] });
    expect(uno.propuestas.map((p) => p.clave)).toEqual(["epoca"]);
    expect(await piezasAhora()).toBe(antes);
  });

  it("no toma los campos de texto largo como destino aunque se pidan", async () => {
    const { propuestas } = await completar(catalogador, { texto, vacios: ["descripcion", "observaciones", "autor"] });
    expect(propuestas.map((p) => p.clave)).toEqual(["autor"]);
  });

  it("con poco texto, o sin campos vacíos, no propone ni pregunta", async () => {
    expect(await completar(catalogador, { texto: "Autor: X", vacios: ["autor"] })).toMatchObject({
      propuestas: [],
      preguntas: [],
    });
    expect(await completar(catalogador, { texto, vacios: [] })).toMatchObject({ propuestas: [], preguntas: [] });
  });

  it("pregunta solo por campos vacíos que el texto marca, hasta 3, y nunca por uno ya lleno", async () => {
    const dudoso =
      "Retablo de madera con escenas de la natividad, hecho en un taller. Época? Autor? Procedencia? Medidas? Estado de conservación?";
    const todos = ["epoca", "autor", "procedencia", "medidas", "estado_conservacion"];
    const muchas = await completar(catalogador, { texto: dudoso, vacios: todos });
    expect(muchas.preguntas).toHaveLength(3);
    expect(new Set(muchas.preguntas.map((p) => p.clave)).size).toBe(3);
    expect(muchas.preguntas.every((p) => todos.includes(p.clave) && p.pregunta.length > 0)).toBe(true);
    // Si el formulario ya tiene la época y el autor, no se pregunta por ellos.
    const sin = await completar(catalogador, { texto: dudoso, vacios: ["procedencia", "medidas"] });
    expect(sin.preguntas.map((p) => p.clave).sort()).toEqual(["medidas", "procedencia"]);
    // Y sin nada ambiguo no hay preguntas.
    expect((await completar(catalogador, { texto, vacios: ["autor", "epoca"] })).preguntas).toEqual([]);
  });

  it("un texto de más de 8 000 caracteres no da error: se analiza el principio", async () => {
    const largo = `${texto} ${"Relleno de la descripción. ".repeat(400)}`;
    expect(largo.length).toBeGreaterThan(8000);
    const { propuestas } = await completar(catalogador, { texto: largo, vacios: ["autor", "epoca"] });
    expect(propuestas.map((p) => p.clave).sort()).toEqual(["autor", "epoca"]);
  });

  it("acepta piezas:crear o piezas:editar, rechaza a quien no tiene ninguno y responde 503 sin IA", async () => {
    expect((await consulta.pedir("POST", "/api/ia/ficha/sugerencias", { texto, vacios: ["autor"] })).status).toBe(403);
    expect((await catalogador.pedir("POST", "/api/ia/ficha/sugerencias", { vacios: ["autor"] })).status).toBe(400);
    habilitar(false);
    try {
      expect((await catalogador.pedir("POST", "/api/ia/ficha/sugerencias", { texto, vacios: ["autor"] })).status).toBe(
        503,
      );
    } finally {
      habilitar(true);
    }
  });
});

describe("ia: normalización asistida de valores históricos (EI-07)", () => {
  type Resp = {
    truncado: boolean;
    items: { valor: string; termino: { id: number; etiqueta: string } | null; confianza: number }[];
  };
  let campoId = 0;
  let maderaId = 0;
  let tesauroOtroId = 0;
  let otroTerminoId = 0;

  beforeAll(async () => {
    const crear = async (ruta: string, cuerpo: unknown) =>
      ((await (await admin.pedir("POST", ruta, cuerpo)).json()) as { id: number; clave?: string }).id;
    const tesauroId = await crear("/api/vocabularios/tesauros", {
      nombre: `Materiales EI-07 ${marca}`,
      fuente: "propio",
    });
    maderaId = await crear(`/api/vocabularios/tesauros/${tesauroId}/terminos`, {
      etiqueta: `Madera ${marca}`,
      padreId: null,
      sinonimos: [],
    });
    // Otro tesauro con un término parecido: nunca debe salir en las propuestas de este campo.
    tesauroOtroId = await crear("/api/vocabularios/tesauros", { nombre: `Otro EI-07 ${marca}`, fuente: "propio" });
    otroTerminoId = await crear(`/api/vocabularios/tesauros/${tesauroOtroId}/terminos`, {
      etiqueta: `Plata ${marca}`,
      padreId: null,
      sinonimos: [],
    });
    campoId = await crear("/api/configuracion/campos", {
      grupo: "Catalogación",
      etiqueta: `Material EI-07 ${marca}`,
      tipo: "termino",
      tesauroId,
    });
  });

  const proponer = async (quien: Sesion, cuerpo: unknown) => {
    const res = await quien.pedir("POST", "/api/ia/normalizacion/sugerencias", cuerpo);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Resp;
  };

  it("propone solo términos del tesauro del campo y dice «ninguno» si no hay equivalente, sin aplicar nada", async () => {
    const antes = await pool.query(`select count(*) as n from asignacion_termino`);
    const { items } = await proponer(catalogador, { campoId, valores: [`Madera ${marca} tallada`, "Plata antigua"] });
    expect(items).toHaveLength(2);
    const madera = items.find((i) => i.valor === `Madera ${marca} tallada`)!;
    expect(madera.termino).toEqual({ id: maderaId, etiqueta: `Madera ${marca}` });
    expect(madera.confianza).toBeGreaterThan(0);
    // «Plata» existe, pero en otro tesauro: no se propone.
    const plata = items.find((i) => i.valor === "Plata antigua")!;
    expect(plata.termino).toBeNull();
    expect(plata.termino?.id).not.toBe(otroTerminoId);
    // Nada se aplicó: la IA solo propone.
    expect(await pool.query(`select count(*) as n from asignacion_termino`)).toEqual(antes);
  });

  it("limpia los saltos de línea de un valor, no lo parte en varios y no marca el tesauro como truncado", async () => {
    const r = await proponer(catalogador, { campoId, valores: [`Madera ${marca}\n- plata tallada`] });
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.valor).toBe(`Madera ${marca} - plata tallada`);
    expect(r.truncado).toBe(false);
  });

  it("no repite un valor pedido dos veces", async () => {
    const { items } = await proponer(catalogador, {
      campoId,
      valores: [`Madera ${marca} tallada`, `Madera ${marca} tallada`],
    });
    expect(items).toHaveLength(1);
  });

  it("rechaza un campo que no es de términos, valores de más y a quien no puede editar piezas; 503 sin IA", async () => {
    const pedir = (quien: Sesion, cuerpo: unknown) => quien.pedir("POST", "/api/ia/normalizacion/sugerencias", cuerpo);
    expect((await pedir(catalogador, { campoId: 2147483000, valores: ["x"] })).status).toBe(404);
    expect((await pedir(catalogador, { campoId, valores: [] })).status).toBe(400);
    expect((await pedir(catalogador, { campoId, valores: Array.from({ length: 51 }, (_, i) => `v${i}`) })).status).toBe(
      400,
    );
    expect((await pedir(consulta, { campoId, valores: ["x"] })).status).toBe(403);
    habilitar(false);
    try {
      expect((await pedir(catalogador, { campoId, valores: ["x"] })).status).toBe(503);
    } finally {
      habilitar(true);
    }
  });
});
