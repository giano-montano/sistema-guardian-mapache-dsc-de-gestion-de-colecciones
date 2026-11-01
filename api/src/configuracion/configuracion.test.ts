// Pruebas de `configuracion`. Cada escritura verifica su registro de auditoría (D-17). Las pruebas cambian la
// configuración compartida (reglas, institución): cada una deja lo que necesita y no depende de lo que dejó otra.
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";
import { claveTecnica } from "../compartido/normalizar";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;
let propiedad: number;
let comodato: number;

beforeAll(async () => {
  [admin, catalogador] = await Promise.all([sesionDe("admin"), sesionDe("catalogador")]);
  const { rows } = await pool.query<{ id: number; nombre: string }>(`select id, nombre from regimen_tenencia`);
  propiedad = rows.find((r) => r.nombre === "Propiedad")!.id;
  comodato = rows.find((r) => r.nombre === "Comodato")!.id;
});

const idDe = async (res: Response) => ((await res.json()) as { id: number }).id;

describe("configuracion: campos de la ficha (RF-54)", () => {
  it("precarga los campos de RF-01, con los base marcados", async () => {
    const res = await catalogador.pedir("GET", "/api/configuracion/campos");
    expect(res.status).toBe(200);
    const campos = (await res.json()) as { clave: string; esBase: boolean }[];
    const base = campos.filter((c) => c.esBase).map((c) => c.clave);
    expect(base).toEqual(["identificadores", "denominacion", "coleccion", "regimen_tenencia", "estado", "ubicacion"]);
    expect(campos.map((c) => c.clave)).toContain("descripcion");
  });

  it("el administrador agrega un campo y marca otro como obligatorio, y ambos quedan auditados", async () => {
    const etiqueta = `Taller ${azar()}`;
    const res = await admin.pedir("POST", "/api/configuracion/campos", {
      etiqueta,
      tipo: "texto",
      grupo: "Catalogación",
    });
    expect(res.status).toBe(201);
    const { id, clave } = (await res.json()) as { id: number; clave: string };
    expect(clave).toBe(claveTecnica(etiqueta));
    expect(await auditoriaDe("campo_ficha", id)).toMatchObject([{ operacion: "crear", usuario_id: admin.id }]);

    const { rows } = await pool.query<{ id: number }>(`select id from campo_ficha where clave = 'epoca'`);
    const epoca = rows[0]!.id;
    expect((await admin.pedir("PATCH", `/api/configuracion/campos/${epoca}`, { obligatorio: true })).status).toBe(200);
    const edicion = (await auditoriaDe("campo_ficha", epoca)).at(-1);
    expect(edicion).toMatchObject({ valor_anterior: { obligatorio: false }, valor_nuevo: { obligatorio: true } });
    await admin.pedir("PATCH", `/api/configuracion/campos/${epoca}`, { obligatorio: false });
  });

  it("una etiqueta repetida, aunque cambien las tildes, da 409", async () => {
    const res = await admin.pedir("POST", "/api/configuracion/campos", {
      etiqueta: "EPOCA",
      tipo: "texto",
      grupo: "Catalogación",
    });
    expect(res.status).toBe(409);
  });

  it("un campo base no se desactiva; uno adicional sí, y vuelve a activarse", async () => {
    const { rows } = await pool.query<{ id: number }>(`select id from campo_ficha where clave = 'ubicacion'`);
    const res = await admin.pedir("POST", `/api/configuracion/campos/${rows[0]!.id}/estado`, { activo: false });
    expect(res.status).toBe(422);

    const id = await idDe(
      await admin.pedir("POST", "/api/configuracion/campos", {
        etiqueta: `Extra ${azar()}`,
        tipo: "si_no",
        grupo: "Otros",
      }),
    );
    expect((await admin.pedir("POST", `/api/configuracion/campos/${id}/estado`, { activo: false })).status).toBe(200);
    expect((await admin.pedir("POST", `/api/configuracion/campos/${id}/estado`, { activo: true })).status).toBe(200);
    expect((await auditoriaDe("campo_ficha", id)).map((r) => r.operacion)).toEqual(["crear", "desactivar", "activar"]);
  });

  it("la denominación no puede quedar opcional", async () => {
    const { rows } = await pool.query<{ id: number }>(`select id from campo_ficha where clave = 'denominacion'`);
    const res = await admin.pedir("PATCH", `/api/configuracion/campos/${rows[0]!.id}`, { obligatorio: false });
    expect(res.status).toBe(422);
  });

  it("si nada cambió, no escribe auditoría", async () => {
    const id = await idDe(
      await admin.pedir("POST", "/api/configuracion/campos", {
        etiqueta: `Igual ${azar()}`,
        tipo: "texto",
        grupo: "G",
      }),
    );
    await admin.pedir("PATCH", `/api/configuracion/campos/${id}`, { grupo: "G" });
    expect((await auditoriaDe("campo_ficha", id)).map((r) => r.operacion)).toEqual(["crear"]);
  });

  it("sin el permiso de configuración, 403", async () => {
    const res = await catalogador.pedir("POST", "/api/configuracion/campos", {
      etiqueta: "X",
      tipo: "texto",
      grupo: "G",
    });
    expect(res.status).toBe(403);
  });

  it("un campo de término exige su tesauro, y uno de diccionario, un diccionario que exista", async () => {
    const res = await admin.pedir("POST", "/api/configuracion/campos", { etiqueta: "X", tipo: "termino", grupo: "G" });
    expect(res.status).toBe(400);
    const cuerpo = (await res.json()) as { detalles: { campo: string }[] };
    expect(cuerpo.detalles.map((d) => d.campo)).toContain("tesauroId");
    const sinDiccionario = await admin.pedir("POST", "/api/configuracion/campos", {
      etiqueta: `Lista ${azar()}`,
      tipo: "diccionario",
      grupo: "G",
      diccionarioId: 999999,
    });
    expect(sinDiccionario.status).toBe(422);
  });
});

describe("configuracion: tipos de identificador (RF-55)", () => {
  const datos = (cambios: Record<string, unknown> = {}) => ({
    nombre: `Tipo ${azar()}`,
    unico: true,
    correlativo: false,
    inmutable: false,
    regimenIds: [propiedad],
    ...cambios,
  });

  it("el código I precargado es único, inmutable y solo aplica a propiedad (RN-02, RN-03)", async () => {
    const res = await catalogador.pedir("GET", "/api/configuracion/tipos-identificador/reglas");
    const tipos = (await res.json()) as { nombre: string; unico: boolean; inmutable: boolean; regimenIds: number[] }[];
    expect(tipos.find((t) => t.nombre === "Código I")).toMatchObject({
      unico: true,
      inmutable: true,
      regimenIds: [propiedad],
    });
  });

  it("crea un tipo con sus reglas y lo audita", async () => {
    const res = await admin.pedir(
      "POST",
      "/api/configuracion/tipos-identificador",
      datos({ formato: "^PUCP-\\d{4}$", formatoEtiqueta: "PUCP-####", regimenIds: [comodato, propiedad] }),
    );
    expect(res.status).toBe(201);
    const id = await idDe(res);
    const { rows } = await pool.query(
      `select regimen_id from tipo_identificador_regimen where tipo_id = $1 order by 1`,
      [id],
    );
    expect(rows.map((r: { regimen_id: number }) => r.regimen_id)).toEqual([propiedad, comodato].sort((a, b) => a - b));
    expect(await auditoriaDe("tipo_identificador", id)).toMatchObject([{ operacion: "crear" }]);
  });

  it("rechaza reglas contradictorias y un formato inválido, con el campo del error", async () => {
    const contradictorio = await admin.pedir(
      "POST",
      "/api/configuracion/tipos-identificador",
      datos({ correlativo: true, unico: false }),
    );
    expect(contradictorio.status).toBe(400);
    const cuerpo = (await contradictorio.json()) as { detalles: { campo: string }[] };
    expect(cuerpo.detalles.map((d) => d.campo)).toContain("unico");

    const regex = await admin.pedir(
      "POST",
      "/api/configuracion/tipos-identificador",
      datos({ formato: "([", formatoEtiqueta: "x" }),
    );
    expect(regex.status).toBe(400);
    expect(
      (await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos({ regimenIds: [] }))).status,
    ).toBe(400);
  });

  it("un nombre repetido da 409 y un régimen que no existe, 422", async () => {
    const nombre = `Rep ${azar()}`;
    expect((await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos({ nombre }))).status).toBe(201);
    expect((await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos({ nombre }))).status).toBe(409);
    const res = await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos({ regimenIds: [999999] }));
    expect(res.status).toBe(422);
  });

  it("no lo marca como único si dos piezas ya comparten un código, y no deja nada a medias", async () => {
    const id = await idDe(await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos({ unico: false })));
    const codigo = `X-${azar()}`;
    for (const denominacion of ["Una", "Otra"]) {
      const res = await catalogador.pedir("POST", "/api/piezas", {
        denominacion,
        identificadores: [{ tipoId: id, valor: codigo }],
      });
      expect(res.status).toBe(201);
    }
    const res = await admin.pedir("PUT", `/api/configuracion/tipos-identificador/${id}`, datos({ unico: true }));
    expect(res.status).toBe(409);
    const { rows } = await pool.query(`select unico from tipo_identificador where id = $1`, [id]);
    expect(rows[0]).toEqual({ unico: false });
    expect((await auditoriaDe("tipo_identificador", id)).map((r) => r.operacion)).toEqual(["crear"]);
  });

  it("cambiar las reglas audita el valor anterior y el nuevo", async () => {
    const original = datos();
    const id = await idDe(await admin.pedir("POST", "/api/configuracion/tipos-identificador", original));
    const res = await admin.pedir("PUT", `/api/configuracion/tipos-identificador/${id}`, {
      ...original,
      inmutable: true,
    });
    expect(res.status).toBe(200);
    expect((await auditoriaDe("tipo_identificador", id)).at(-1)).toMatchObject({
      operacion: "editar",
      valor_anterior: { inmutable: false },
      valor_nuevo: { inmutable: true },
    });
  });

  it("guardar las mismas reglas no escribe auditoría", async () => {
    const original = datos({ regimenIds: [comodato, propiedad] });
    const id = await idDe(await admin.pedir("POST", "/api/configuracion/tipos-identificador", original));
    expect((await admin.pedir("PUT", `/api/configuracion/tipos-identificador/${id}`, original)).status).toBe(200);
    expect((await auditoriaDe("tipo_identificador", id)).map((r) => r.operacion)).toEqual(["crear"]);
  });

  it("sin formato no guarda ni audita una etiqueta de formato", async () => {
    const id = await idDe(
      await admin.pedir(
        "POST",
        "/api/configuracion/tipos-identificador",
        datos({ formato: "", formatoEtiqueta: "Libre" }),
      ),
    );
    const [alta] = await auditoriaDe("tipo_identificador", id);
    expect(alta!.valor_nuevo).toMatchObject({ formato: null, formatoEtiqueta: null });
  });

  it("un tipo desactivado deja de ofrecerse", async () => {
    const id = await idDe(await admin.pedir("POST", "/api/configuracion/tipos-identificador", datos()));
    await admin.pedir("POST", `/api/configuracion/tipos-identificador/${id}/estado`, { activo: false });
    const activos = (await (await catalogador.pedir("GET", "/api/configuracion/tipos-identificador")).json()) as {
      id: number;
    }[];
    expect(activos.map((t) => t.id)).not.toContain(id);
    expect((await auditoriaDe("tipo_identificador", id)).map((r) => r.operacion)).toEqual(["crear", "desactivar"]);
  });
});

describe("configuracion: regímenes de tenencia (RF-56)", () => {
  it("precarga propiedad, comodato y préstamo temporal", async () => {
    const res = await catalogador.pedir("GET", "/api/configuracion/regimenes");
    const nombres = ((await res.json()) as { nombre: string }[]).map((r) => r.nombre);
    expect(nombres.slice(0, 3)).toEqual(["Propiedad", "Comodato", "Préstamo temporal"]);
  });

  it("crea un régimen con los identificadores que admite, y lo audita", async () => {
    const { rows } = await pool.query<{ id: number }>(`select id from tipo_identificador where nombre = 'PUCP'`);
    const res = await admin.pedir("POST", "/api/configuracion/regimenes", {
      nombre: `Depósito ${azar()}`,
      tipoIdentificadorIds: [rows[0]!.id],
    });
    expect(res.status).toBe(201);
    const id = await idDe(res);
    const regimenes = (await (await catalogador.pedir("GET", "/api/configuracion/regimenes")).json()) as {
      id: number;
      tipoIdentificadorIds: number[];
    }[];
    expect(regimenes.find((r) => r.id === id)?.tipoIdentificadorIds).toEqual([rows[0]!.id]);
    expect(await auditoriaDe("regimen_tenencia", id)).toMatchObject([{ operacion: "crear", usuario_id: admin.id }]);
  });

  it("editar los identificadores admitidos cambia también las reglas del tipo", async () => {
    const id = await idDe(
      await admin.pedir("POST", "/api/configuracion/regimenes", { nombre: `R ${azar()}`, tipoIdentificadorIds: [] }),
    );
    const { rows } = await pool.query<{ id: number }>(`select id from tipo_identificador where nombre = 'Código I'`);
    const codigoI = rows[0]!.id;
    const res = await admin.pedir("PUT", `/api/configuracion/regimenes/${id}`, {
      nombre: `R ${azar()}`,
      tipoIdentificadorIds: [codigoI],
    });
    expect(res.status).toBe(200);
    const tipos = (await (await admin.pedir("GET", "/api/configuracion/tipos-identificador/reglas")).json()) as {
      id: number;
      regimenIds: number[];
    }[];
    expect(tipos.find((t) => t.id === codigoI)?.regimenIds).toContain(id);
    await admin.pedir("PUT", `/api/configuracion/regimenes/${id}`, { nombre: `R ${azar()}`, tipoIdentificadorIds: [] });
  });

  it("un nombre repetido da 409", async () => {
    const res = await admin.pedir("POST", "/api/configuracion/regimenes", {
      nombre: "Comodato",
      tipoIdentificadorIds: [],
    });
    expect(res.status).toBe(409);
  });
});

describe("configuracion: reglas de importación (RF-58)", () => {
  it("se precargan con aprobación obligatoria (RN-08)", async () => {
    const reglas = (await (await admin.pedir("GET", "/api/configuracion/reglas-importacion")).json()) as {
      requiereAprobacion: boolean;
    };
    expect(reglas.requiereAprobacion).toBe(true);
  });

  it("cambia los criterios de duplicado y los audita", async () => {
    const nuevas = {
      requiereAprobacion: true,
      permisoAprobacion: "importacion:aprobar",
      criteriosDuplicado: [
        { campos: ["denominacion"], comparacion: "similitud", umbral: 0.85 },
        { campos: ["identificadores"], comparacion: "exacta", umbral: null },
      ],
    };
    expect((await admin.pedir("PUT", "/api/configuracion/reglas-importacion", nuevas)).status).toBe(200);
    expect(await (await admin.pedir("GET", "/api/configuracion/reglas-importacion")).json()).toEqual(nuevas);
    expect((await auditoriaDe("regla_importacion", "importacion")).at(-1)).toMatchObject({
      operacion: "editar",
      usuario_id: admin.id,
    });
  });

  it("un campo que usa un criterio de duplicado no se desactiva", async () => {
    const res = await admin.pedir("POST", "/api/configuracion/campos", {
      etiqueta: `Criterio ${azar()}`,
      tipo: "texto",
      grupo: "G",
    });
    const { id, clave } = (await res.json()) as { id: number; clave: string };
    await admin.pedir("PUT", "/api/configuracion/reglas-importacion", {
      requiereAprobacion: true,
      permisoAprobacion: "importacion:aprobar",
      criteriosDuplicado: [{ campos: [clave], comparacion: "exacta", umbral: null }],
    });
    expect((await admin.pedir("POST", `/api/configuracion/campos/${id}/estado`, { activo: false })).status).toBe(409);
    await admin.pedir("PUT", "/api/configuracion/reglas-importacion", {
      requiereAprobacion: true,
      permisoAprobacion: "importacion:aprobar",
      criteriosDuplicado: [],
    });
    expect((await admin.pedir("POST", `/api/configuracion/campos/${id}/estado`, { activo: false })).status).toBe(200);
  });

  it("rechaza un campo que no existe y un umbral sin similitud", async () => {
    const base = { requiereAprobacion: true, permisoAprobacion: "importacion:aprobar" };
    const sinCampo = await admin.pedir("PUT", "/api/configuracion/reglas-importacion", {
      ...base,
      criteriosDuplicado: [{ campos: ["no_existe"], comparacion: "exacta", umbral: null }],
    });
    expect(sinCampo.status).toBe(422);
    const umbral = await admin.pedir("PUT", "/api/configuracion/reglas-importacion", {
      ...base,
      criteriosDuplicado: [{ campos: ["denominacion"], comparacion: "exacta", umbral: 0.9 }],
    });
    expect(umbral.status).toBe(400);
  });

  it("solo las ve quien tiene permiso de configuración", async () => {
    expect((await catalogador.pedir("GET", "/api/configuracion/reglas-importacion")).status).toBe(403);
  });
});

describe("configuracion: institución (RF-59)", () => {
  it("cualquier usuario la lee; el administrador la cambia y queda auditado", async () => {
    const actual = (await (await catalogador.pedir("GET", "/api/configuracion/institucion")).json()) as Record<
      string,
      string
    >;
    expect(actual.propietarioLegal).toBe("Pontificia Universidad Católica del Perú");
    const direccion = `Jr. Prueba ${azar()}`;
    expect((await admin.pedir("PUT", "/api/configuracion/institucion", { ...actual, direccion })).status).toBe(200);
    const nueva = (await (await catalogador.pedir("GET", "/api/configuracion/institucion")).json()) as Record<
      string,
      string
    >;
    expect(nueva.direccion).toBe(direccion);
    expect((await auditoriaDe("institucion", "institucion")).at(-1)).toMatchObject({
      valor_anterior: { direccion: actual.direccion },
      valor_nuevo: { direccion },
    });
  });

  it("valida el correo y exige permiso", async () => {
    const actual = await (await admin.pedir("GET", "/api/configuracion/institucion")).json();
    const mal = await admin.pedir("PUT", "/api/configuracion/institucion", {
      ...(actual as object),
      correo: "no-es-correo",
    });
    expect(mal.status).toBe(400);
    expect((await catalogador.pedir("PUT", "/api/configuracion/institucion", actual)).status).toBe(403);
  });
});
