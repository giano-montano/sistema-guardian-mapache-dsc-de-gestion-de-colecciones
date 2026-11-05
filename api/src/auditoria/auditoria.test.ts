import { beforeAll, describe, expect, it } from "vitest";
import { azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Listado = { total: number; items: { entidad: string; registroId: string; operacion: string; usuario: string }[] };
let admin: Sesion;
let responsable: Sesion;
let catalogador: Sesion;

beforeAll(async () => {
  [admin, responsable, catalogador] = await Promise.all([
    sesionDe("admin"),
    sesionDe("responsable"),
    sesionDe("catalogador"),
  ]);
});

describe("auditoria: descarga (RNF-11)", () => {
  it("baja en CSV lo filtrado y solo con el permiso de exportar", async () => {
    const otro = await sesionDe("catalogador");
    const res = await otro.pedir("POST", "/api/piezas", { denominacion: `=Fórmula ${azar()}` });
    const { id } = (await res.json()) as { id: number };
    expect((await responsable.pedir("GET", "/api/auditoria/exportar")).status).toBe(403);

    const descarga = await admin.pedir("GET", `/api/auditoria/exportar?entidad=pieza&registroId=${id}`);
    expect(descarga.status).toBe(200);
    expect(descarga.headers.get("content-type")).toContain("text/csv");
    const lineas = (await descarga.text()).trim().split("\r\n");
    expect(lineas).toHaveLength(2);
    expect(lineas[0]).toContain("Valor nuevo");
    expect(lineas[1]).toContain(`;pieza;${id};crear;`);
  });
});

describe("auditoria: consulta (RNF-11)", () => {
  it("lista la auditoría filtrada por usuario y por registro, con el nombre de quien hizo el cambio", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: `Auditada ${azar()}`,
      identificadores: [],
    });
    const { id } = (await res.json()) as { id: number };
    const listado = (await (
      await admin.pedir("GET", `/api/auditoria?entidad=pieza&registroId=${id}&usuarioId=${catalogador.id}`)
    ).json()) as Listado;
    expect(listado.total).toBe(1);
    expect(listado.items[0]).toMatchObject({ entidad: "pieza", registroId: String(id), operacion: "crear" });
    expect(listado.items[0]!.usuario).toBe(`Prueba ${catalogador.usuario}`);

    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    const deHoy = (await (
      await admin.pedir("GET", `/api/auditoria?registroId=${id}&desde=${hoy}&hasta=${hoy}`)
    ).json()) as Listado;
    expect(deHoy.total).toBe(1);
  });

  it("el historial de una pieza lo ve el responsable; la auditoría completa, solo seguridad:ver", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: "Con historial", identificadores: [] });
    const { id } = (await res.json()) as { id: number };
    const historial = await responsable.pedir("GET", `/api/auditoria/piezas/${id}`);
    expect(historial.status).toBe(200);
    expect(((await historial.json()) as unknown[]).length).toBe(1);
    expect((await catalogador.pedir("GET", `/api/auditoria/piezas/${id}`)).status).toBe(403);
    expect((await responsable.pedir("GET", "/api/auditoria")).status).toBe(403);
  });

  it("nadie modifica ni borra la auditoría, tampoco el dueño de la BD", async () => {
    await expect(
      pool.query(`update auditoria set motivo = 'x' where id = (select max(id) from auditoria)`),
    ).rejects.toThrow(/no se modifica/);
    await expect(pool.query(`delete from auditoria where id = (select max(id) from auditoria)`)).rejects.toThrow(
      /no se modifica/,
    );
  });
});
