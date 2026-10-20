import { beforeAll, describe, expect, it } from "vitest";
import { azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Listado = { total: number; items: { id: number; denominacion: string }[] };
let catalogador: Sesion;
let consulta: Sesion;
let codigoI: number;

beforeAll(async () => {
  [catalogador, consulta] = await Promise.all([sesionDe("catalogador"), sesionDe("consulta")]);
  const { rows } = await pool.query<{ id: number }>(`select id from tipo_identificador where nombre = 'Código I'`);
  codigoI = rows[0]!.id;
});

async function crear(denominacion: string, codigo: string) {
  const res = await catalogador.pedir("POST", "/api/piezas", {
    denominacion,
    identificadores: [{ tipoId: codigoI, valor: codigo }],
  });
  return ((await res.json()) as { id: number }).id;
}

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
