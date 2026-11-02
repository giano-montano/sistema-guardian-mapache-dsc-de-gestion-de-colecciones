import { beforeAll, describe, expect, it } from "vitest";
import { azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Listado = { total: number; items: { id: number; denominacion: string }[] };
let admin: Sesion;
let catalogador: Sesion;
let consulta: Sesion;
let codigoI: number;

beforeAll(async () => {
  [admin, catalogador, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("consulta"),
  ]);
  const { rows } = await pool.query<{ id: number }>(`select id from tipo_identificador where nombre = 'Código I'`);
  codigoI = rows[0]!.id;
});

async function crear(denominacion: string, codigo: string, extra: Record<string, unknown> = {}) {
  const res = await catalogador.pedir("POST", "/api/piezas", {
    denominacion,
    identificadores: [{ tipoId: codigoI, valor: codigo }],
    ...extra,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** Crea con el admin y devuelve el id. */
async function alta(ruta: string, cuerpo: Record<string, unknown>) {
  const res = await admin.pedir("POST", ruta, cuerpo);
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** Los ids que devuelve la búsqueda con esos filtros. */
async function buscar(query: string) {
  const res = await consulta.pedir("GET", `/api/consulta/piezas?tamano=100&${query}`);
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as Listado).items.map((p) => p.id).sort((a, b) => a - b);
}

const campo = (clave: string, valor: string | number) => `campo=${encodeURIComponent(`${clave}:${valor}`)}`;

describe("consulta (RF-41, RF-42, RF-44)", () => {
  it("encuentra por código en cualquier formato (RF-41)", async () => {
    const n = Math.floor(Math.random() * 1e6);
    const id = await crear("Toro de Pucará", `I-${String(n).padStart(8, "0")}`);
    for (const formato of [`i ${n}`, `I${n}`, `I - 000${n}`]) {
      const res = await consulta.pedir("GET", `/api/consulta/piezas?codigo=${encodeURIComponent(formato)}`);
      const listado = (await res.json()) as Listado;
      expect(listado.items.map((p) => p.id)).toEqual([id]);
    }
  });

  it("busca por texto sin importar tildes (RF-42)", async () => {
    const palabra = `Huacoxyz${azar()}`;
    const id = await crear(`Cerámica ${palabra}`, `I-${azar()}`);
    const res = await consulta.pedir("GET", `/api/consulta/piezas?texto=ceramica%20${palabra}`);
    expect(((await res.json()) as Listado).items.map((p) => p.id)).toEqual([id]);
  });

  it("pagina los resultados", async () => {
    const res = await consulta.pedir("GET", "/api/consulta/piezas?tamano=2&pagina=1");
    const listado = (await res.json()) as Listado;
    expect(listado.items.length).toBeLessThanOrEqual(2);
    expect(listado.total).toBeGreaterThanOrEqual(listado.items.length);
  });

  it("las bajas solo las lista quien puede restaurarlas", async () => {
    expect((await consulta.pedir("GET", "/api/consulta/piezas?estado=bajas")).status).toBe(403);
  });

  it("devuelve la ficha con identificadores y responsables (RF-14, RF-44)", async () => {
    const id = await crear("Retablo", `I-${azar()}`);
    const res = await consulta.pedir("GET", `/api/consulta/piezas/${id}`);
    expect(res.status).toBe(200);
    const ficha = (await res.json()) as { creadoPor: string; identificadores: unknown[] };
    expect(ficha.creadoPor).toBe(`Prueba ${catalogador.usuario}`);
    expect(ficha.identificadores).toHaveLength(1);
  });
});

describe("consulta: filtros por atributos (RF-42, RF-43)", () => {
  it("un término genérico trae las piezas con sus términos específicos", async () => {
    const tesauroId = await alta("/api/vocabularios/tesauros", { nombre: `Técnicas ${azar()}`, fuente: "propio" });
    const termino = (etiqueta: string, padreId: number | null) =>
      alta(`/api/vocabularios/tesauros/${tesauroId}/terminos`, { etiqueta, padreId, sinonimos: [] });
    const ceramica = await termino("Cerámica", null);
    const vidriada = await termino("Cerámica vidriada", ceramica);
    const mayolica = await termino("Mayólica", vidriada);
    const textil = await termino("Textil", null);
    const { clave } = (await (
      await admin.pedir("POST", "/api/configuracion/campos", {
        grupo: "Catalogación",
        etiqueta: `Técnica ${azar()}`,
        tipo: "termino",
        tesauroId,
      })
    ).json()) as { clave: string };

    const plato = await crear("Plato", `I-${azar()}`, { valores: { [clave]: [mayolica] } });
    const jarra = await crear("Jarra", `I-${azar()}`, { valores: { [clave]: [ceramica] } });
    await crear("Manta", `I-${azar()}`, { valores: { [clave]: [textil] } });

    expect(await buscar(campo(clave, ceramica))).toEqual([plato, jarra].sort((a, b) => a - b));
    expect(await buscar(campo(clave, vidriada))).toEqual([plato]);
  });

  it("una colección y una ubicación traen también a sus dependientes", async () => {
    const padre = await alta("/api/colecciones", { nombre: `Textiles ${azar()}` });
    const hija = await alta("/api/colecciones", { nombre: "Mantas", padreId: padre });
    const sede = await alta("/api/ubicaciones", { nombre: `Sede ${azar()}`, nivel: "Sede" });
    const vitrina = await alta("/api/ubicaciones", { nombre: "Vitrina A", nivel: "Vitrina", padreId: sede });
    const enHija = await crear("Manta", `I-${azar()}`, { coleccionId: hija, ubicacionId: vitrina });
    const enPadre = await crear("Faja", `I-${azar()}`, { coleccionId: padre });

    expect(await buscar(`coleccionId=${padre}`)).toEqual([enHija, enPadre].sort((a, b) => a - b));
    expect(await buscar(`coleccionId=${hija}`)).toEqual([enHija]);
    expect(await buscar(`ubicacionId=${sede}`)).toEqual([enHija]);
    // RF-43: los filtros se combinan con AND.
    expect(await buscar(`coleccionId=${padre}&ubicacionId=${sede}`)).toEqual([enHija]);
  });

  it("filtra por texto sin tildes, por diccionario y por número, combinados", async () => {
    const autor = `Sabogal${azar()}`;
    const dicc = await pool.query<{ id: number }>(
      `select id::int from diccionario where clave = 'estado_conservacion'`,
    );
    const valor = (etiqueta: string) =>
      alta(`/api/vocabularios/diccionarios/${dicc.rows[0]!.id}/valores`, { etiqueta: `${etiqueta} ${azar()}` });
    const [bueno, regular] = await Promise.all([valor("Bueno"), valor("Regular")]);
    const { clave: peso } = (await (
      await admin.pedir("POST", "/api/configuracion/campos", {
        grupo: "Catalogación",
        etiqueta: `Peso ${azar()}`,
        tipo: "numero",
      })
    ).json()) as { clave: string };

    const a = await crear("Grabado", `I-${azar()}`, {
      valores: { autor: `José ${autor}`, estado_conservacion: bueno, [peso]: 1.5 },
    });
    const b = await crear("Óleo", `I-${azar()}`, { valores: { autor: `JOSÉ ${autor}`, estado_conservacion: regular } });

    expect(await buscar(campo("autor", `jose ${autor.toLowerCase()}`))).toEqual([a, b].sort((x, y) => x - y));
    expect(await buscar(`${campo("autor", autor)}&${campo("estado_conservacion", bueno)}`)).toEqual([a]);
    expect(await buscar(`${campo("autor", autor)}&${campo(peso, "1.50")}`)).toEqual([a]);
  });

  it("rechaza con el detalle un campo que no existe, uno del sistema o un valor inválido", async () => {
    for (const filtro of [
      campo("no_existe", 1),
      campo("denominacion", "x"),
      campo("tecnica", "cerámica"),
      "campo=sinvalor",
    ]) {
      const res = await consulta.pedir("GET", `/api/consulta/piezas?${filtro}`);
      expect(res.status, filtro).toBe(400);
    }
  });
});

describe("consulta: casos de borde de la búsqueda", () => {
  it("un término de otro tesauro es un error, no una búsqueda vacía", async () => {
    const otro = await alta("/api/vocabularios/tesauros", { nombre: `Otro ${azar()}`, fuente: "propio" });
    const ajeno = await alta(`/api/vocabularios/tesauros/${otro}/terminos`, {
      etiqueta: "Ajeno",
      padreId: null,
      sinonimos: [],
    });
    const tesauroId = await alta("/api/vocabularios/tesauros", { nombre: `Propio ${azar()}`, fuente: "propio" });
    const { clave } = (await (
      await admin.pedir("POST", "/api/configuracion/campos", {
        grupo: "Catalogación",
        etiqueta: `Material ${azar()}`,
        tipo: "termino",
        tesauroId,
      })
    ).json()) as { clave: string };
    for (const id of [ajeno, 999_999_999])
      expect((await consulta.pedir("GET", `/api/consulta/piezas?${campo(clave, id)}`)).status).toBe(400);
  });

  it("una página pasada del final trae el total de todas formas", async () => {
    const coleccionId = await alta("/api/colecciones", { nombre: `Pocas ${azar()}` });
    await crear("Única", `I-${azar()}`, { coleccionId });
    const res = await consulta.pedir("GET", `/api/consulta/piezas?coleccionId=${coleccionId}&pagina=5`);
    expect((await res.json()) as Listado).toMatchObject({ total: 1, items: [] });
  });
});
