// Pruebas de lo que alimenta Inicio y las listas de trabajo: el resumen, la caja de búsqueda única, las piezas que esperan
// código y las que no tienen fotos, y la imagen principal en el listado.
import { beforeAll, describe, expect, it } from "vitest";
import { azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Item = {
  id: number;
  incompleta: boolean;
  miniatura: string | null;
  coleccion: string | null;
  ubicacion: string | null;
};
type Resumen = {
  activas: number;
  incompletas: number;
  completitud: number;
  enCuracion: number;
  tipoPrincipal: { id: number; nombre: string } | null;
  pendientesDeCodigo: number | null;
  sinFotos: number | null;
  porEstado: { estado: string | null; piezas: number }[];
};

let admin: Sesion;
let catalogador: Sesion;
let consulta: Sesion;
let codigoI: number;
let comodato: number;
let identificadores: number;

beforeAll(async () => {
  [admin, catalogador, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("consulta"),
  ]);
  const tipos = await pool.query<{ id: number }>(`select id::int from tipo_identificador where nombre = 'Código I'`);
  codigoI = tipos.rows[0]!.id;
  const regimenes = await pool.query<{ id: number }>(`select id::int from regimen_tenencia where nombre = 'Comodato'`);
  comodato = regimenes.rows[0]!.id;
  const campo = await pool.query<{ id: number }>(`select id::int from campo_ficha where clave = 'identificadores'`);
  identificadores = campo.rows[0]!.id;
});

async function crear(datos: Record<string, unknown>) {
  const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: `Pieza ${azar()}`, ...datos });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

const buscar = async (quien: Sesion, query: string) => {
  const res = await quien.pedir("GET", `/api/consulta/piezas?tamano=100&${query}`);
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { items: Item[] }).items;
};
const ids = (items: Item[]) => items.map((i) => i.id);
const resumen = async (quien: Sesion) => (await (await quien.pedir("GET", "/api/consulta/resumen")).json()) as Resumen;

describe("consulta: la caja de búsqueda única (RF-41, RF-42)", () => {
  it("encuentra por código en cualquier formato, por palabra y por parte de la denominación, sin tildes", async () => {
    const marca = azar();
    const n = Math.floor(Math.random() * 1e8);
    const id = await crear({
      denominacion: `Cerámica Xq${marca}`,
      identificadores: [{ tipoId: codigoI, valor: `I-${String(n).padStart(9, "0")}` }],
    });
    expect(ids(await buscar(consulta, `q=${encodeURIComponent(`i ${n}`)}`))).toEqual([id]);
    expect(ids(await buscar(consulta, `q=ceramica%20xq${marca}`))).toEqual([id]);
    expect(ids(await buscar(consulta, `q=xq${marca.slice(0, 6)}`))).toEqual([id]);
    expect(await buscar(consulta, `q=noexiste${marca}`)).toEqual([]);
  });
});

describe("consulta: listas de trabajo (RF-06, RF-10)", () => {
  it("las pendientes de código no incluyen a las que su régimen no se lo admite (RF-04)", async () => {
    const pendiente = await crear({});
    const enComodato = await crear({ regimenId: comodato });
    const conCodigo = await crear({ identificadores: [{ tipoId: codigoI, valor: `I-${azar()}` }] });
    const lista = ids(await buscar(catalogador, `pendienteTipoId=${codigoI}`));
    expect(lista).toContain(pendiente);
    expect(lista).not.toContain(enComodato);
    expect(lista).not.toContain(conCodigo);
  });

  it("muestra la imagen principal en el listado y saca a la pieza de las que no tienen fotos", async () => {
    const id = await crear({});
    expect(ids(await buscar(catalogador, "sinFotos=si"))).toContain(id);
    const pedido = await catalogador.pedir("POST", `/api/adjuntos/piezas/${id}/subidas`, {
      clase: "foto",
      tipoContenido: "image/jpeg",
      bytes: 100,
    });
    const { clave } = (await pedido.json()) as { clave: string };
    const registro = await catalogador.pedir("POST", `/api/adjuntos/piezas/${id}`, {
      clase: "foto",
      clave,
      nombreArchivo: "x.jpg",
      tipoContenido: "image/jpeg",
      bytes: 100,
    });
    expect(registro.status).toBe(201);
    expect(ids(await buscar(catalogador, "sinFotos=si"))).not.toContain(id);
    expect(ids(await buscar(catalogador, "sinFotos=no"))).toContain(id);
    // Los grupos «sin dato» de los reportes: la pieza no tiene estado ni ubicación.
    expect(ids(await buscar(catalogador, "sinEstado=si&sinUbicacion=si"))).toContain(id);
    const item = (await buscar(catalogador, "")).find((i) => i.id === id);
    expect(item?.miniatura).toContain(clave);
  });
});

describe("consulta: resumen del catálogo", () => {
  it("cuenta las piezas activas, las que esperan código y las de curación", async () => {
    const antes = await resumen(consulta);
    expect(antes.tipoPrincipal?.id).toBe(codigoI);
    const id = await crear({});
    const despues = await resumen(consulta);
    expect(despues.activas).toBe(antes.activas + 1);
    expect(despues.pendientesDeCodigo).toBe(antes.pendientesDeCodigo! + 1);
    expect(despues.sinFotos).toBe(antes.sinFotos! + 1);
    await pool.query(`update pieza set revision = 'pendiente' where id = $1`, [id]);
    expect((await resumen(consulta)).enCuracion).toBe(antes.enCuracion + 1);
    expect(despues.completitud).toBeGreaterThanOrEqual(0);
    expect(despues.completitud).toBeLessThanOrEqual(100);
    expect(despues.porEstado.reduce((s, e) => s + e.piezas, 0)).toBe(despues.activas);
  });

  it("no cuenta lo que el rol no ve (RF-57)", async () => {
    const { rows } = await pool.query<{ id: number }>(`select id::int from rol where nombre = 'Consulta'`);
    const rolId = rows[0]!.id;
    const fijar = (ocultos: string[]) => admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos });
    expect((await fijar(["identificadores", "fotos", "estado"])).status).toBe(200);
    try {
      const r = await resumen(consulta);
      expect(r).toMatchObject({ tipoPrincipal: null, pendientesDeCodigo: null, sinFotos: null, porEstado: [] });
      // Un campo obligatorio vacío pero oculto para el rol no hace incompleta a la pieza (RF-27, RF-57).
      const sinIdentificador = await crear({});
      await admin.pedir("PATCH", `/api/configuracion/campos/${identificadores}`, { obligatorio: true });
      try {
        expect((await buscar(consulta, "")).find((i) => i.id === sinIdentificador)?.incompleta).toBe(false);
        expect(ids(await buscar(consulta, "incompletas=si"))).not.toContain(sinIdentificador);
        expect((await buscar(admin, "")).find((i) => i.id === sinIdentificador)?.incompleta).toBe(true);
      } finally {
        await admin.pedir("PATCH", `/api/configuracion/campos/${identificadores}`, { obligatorio: false });
      }
      expect((await consulta.pedir("GET", "/api/consulta/piezas?sinFotos=si")).status).toBe(400);
      expect((await buscar(consulta, "")).every((i) => i.miniatura === null)).toBe(true);
    } finally {
      await fijar([]);
    }
  });
});
