// Pruebas del componente de ejemplo. Además de la respuesta HTTP, cada escritura verifica su registro de
// auditoría: una ruta que escribe sin auditar incumple RNF-11 en silencio (D-17).
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let catalogador: Sesion;
let responsable: Sesion;
let consulta: Sesion;
let codigoI: number;

beforeAll(async () => {
  [catalogador, responsable, consulta] = await Promise.all([
    sesionDe("catalogador"),
    sesionDe("responsable"),
    sesionDe("consulta"),
  ]);
  const { rows } = await pool.query<{ id: number }>(`select id from tipo_identificador where nombre = 'Código I'`);
  codigoI = rows[0]!.id;
});

async function crear(denominacion = `Máscara ${azar()}`, codigo = `I-${azar()}`) {
  const res = await catalogador.pedir("POST", "/api/piezas", {
    denominacion,
    descripcion: "Máscara de madera",
    identificadores: [{ tipoId: codigoI, valor: codigo }],
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

describe("piezas: crear", () => {
  it("crea la pieza con sus identificadores y lo audita con el usuario", async () => {
    const id = await crear("Retablo ayacuchano", "i-000777");
    const { rows } = await pool.query(
      `select valor_original, valor_normalizado from identificador where pieza_id = $1`,
      [id],
    );
    expect(rows).toEqual([{ valor_original: "i-000777", valor_normalizado: "I777" }]);
    const [registro, ...resto] = await auditoriaDe("pieza", id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ operacion: "crear", usuario_id: catalogador.id });
    expect(registro!.valor_nuevo).toMatchObject({ denominacion: "Retablo ayacuchano" });
  });

  it("un código único repetido en otra pieza da 409 y no deja nada a medias", async () => {
    const codigo = `I-${azar()}`;
    await crear(undefined, codigo);
    const antes = await pool.query(`select count(*)::int as n from pieza`);
    const res = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: "Otra",
      identificadores: [{ tipoId: codigoI, valor: codigo.toLowerCase() }],
    });
    expect(res.status).toBe(409);
    const despues = await pool.query(`select count(*)::int as n from pieza`);
    expect(despues.rows[0].n).toBe(antes.rows[0].n);
  });

  it("valida los datos y devuelve el campo con el error", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: "  ", identificadores: [] });
    expect(res.status).toBe(400);
    const cuerpo = (await res.json()) as { detalles: { campo: string }[] };
    expect(cuerpo.detalles.map((d) => d.campo)).toContain("denominacion");
  });

  it("sin el permiso piezas:crear, 403", async () => {
    const res = await consulta.pedir("POST", "/api/piezas", { denominacion: "X", identificadores: [] });
    expect(res.status).toBe(403);
  });
});

describe("piezas: editar", () => {
  it("guarda y audita solo lo que cambió, con el valor anterior", async () => {
    const id = await crear("Mate burilado");
    const res = await catalogador.pedir("PATCH", `/api/piezas/${id}`, {
      denominacion: "Mate burilado de Cochas",
      descripcion: "Máscara de madera",
    });
    expect(res.status).toBe(200);
    const edicion = (await auditoriaDe("pieza", id)).find((r) => r.operacion === "editar");
    expect(edicion).toMatchObject({
      valor_anterior: { denominacion: "Mate burilado" },
      valor_nuevo: { denominacion: "Mate burilado de Cochas" },
    });
  });

  it("si nada cambió, no escribe auditoría", async () => {
    const id = await crear("Cerámica");
    await catalogador.pedir("PATCH", `/api/piezas/${id}`, { denominacion: "Cerámica" });
    expect((await auditoriaDe("pieza", id)).map((r) => r.operacion)).toEqual(["crear"]);
  });

  it("una pieza que no existe da 404", async () => {
    expect((await catalogador.pedir("PATCH", "/api/piezas/999999999", { denominacion: "X" })).status).toBe(404);
  });
});

describe("piezas: baja y restauración (RF-13)", () => {
  it("la baja exige permiso de aprobar y motivo, y queda auditada", async () => {
    const id = await crear();
    expect((await catalogador.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Duplicada" })).status).toBe(403);
    expect((await responsable.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "" })).status).toBe(400);
    expect((await responsable.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Duplicada" })).status).toBe(200);
    const baja = (await auditoriaDe("pieza", id)).find((r) => r.operacion === "baja");
    expect(baja).toMatchObject({ usuario_id: responsable.id, motivo: "Duplicada" });
  });

  it("una pieza dada de baja no se edita, no sale en la consulta y se puede restaurar", async () => {
    const id = await crear();
    await responsable.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Error de registro" });
    expect((await catalogador.pedir("PATCH", `/api/piezas/${id}`, { denominacion: "X" })).status).toBe(409);
    expect((await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).status).toBe(404);

    expect((await responsable.pedir("POST", `/api/piezas/${id}/restaurar`)).status).toBe(200);
    expect((await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).status).toBe(200);
    expect((await auditoriaDe("pieza", id)).map((r) => r.operacion)).toEqual(["crear", "baja", "restaurar"]);
  });
});
