// Pruebas del componente `piezas`. Además de la respuesta HTTP, cada escritura verifica su registro de auditoría: una
// ruta que escribe sin auditar incumple RNF-11 en silencio (D-17). Los datos son sintéticos.
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Ficha = {
  modificadoEn: string;
  valores: Record<string, unknown>;
  terminos: { campoId: number; terminoId: number | null; etiqueta: string | null }[];
  identificadores: { id: number; tipo: string; valorOriginal: string }[];
  coleccion: { id: number; nombre: string } | null;
  regimen: { id: number; nombre: string } | null;
  estado: { id: number; nombre: string } | null;
  ubicacion: { id: number; nombre: string } | null;
  faltantes: { clave: string }[];
  revision: string | null;
  validadoPor: string | null;
  historialEstado: { anterior: string | null; nuevo: string; motivo: string }[];
  historialUbicacion: { anterior: string | null; nuevo: string }[];
};
type Detalles = { error: string; detalles?: { campo: string; mensaje: string }[] };

let admin: Sesion;
let catalogador: Sesion;
let responsable: Sesion;
let consulta: Sesion;
let codigoI: number;
let codigoColeccion: number;
const regimen: Record<string, number> = {};
const estado: Record<string, number> = {};

beforeAll(async () => {
  [admin, catalogador, responsable, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("responsable"),
    sesionDe("consulta"),
  ]);
  const tipos = await pool.query<{ id: number; nombre: string }>(`select id::int, nombre from tipo_identificador`);
  codigoI = tipos.rows.find((t) => t.nombre === "Código I")!.id;
  codigoColeccion = tipos.rows.find((t) => t.nombre === "Código de colección")!.id;
  for (const r of (await pool.query<{ id: number; nombre: string }>(`select id::int, nombre from regimen_tenencia`))
    .rows)
    regimen[r.nombre] = r.id;
  const estados = await pool.query<{ id: number; etiqueta: string }>(
    `select v.id::int, v.etiqueta from valor_diccionario v join diccionario d on d.id = v.diccionario_id
      where d.clave = 'estado_pieza'`,
  );
  for (const e of estados.rows) estado[e.etiqueta] = e.id;
});

async function crear(datos: Record<string, unknown> = {}) {
  const res = await catalogador.pedir("POST", "/api/piezas", {
    denominacion: `Máscara ${azar()}`,
    identificadores: [{ tipoId: codigoI, valor: `I-${azar()}` }],
    ...datos,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

const ficha = async (id: number) => (await (await consulta.pedir("GET", `/api/consulta/piezas/${id}`)).json()) as Ficha;

/** Edita con la versión vigente de la ficha, como lo hace el formulario. */
async function editar(id: number, cambios: Record<string, unknown>, quien: Sesion = catalogador) {
  const version = (await ficha(id)).modificadoEn;
  return quien.pedir("PATCH", `/api/piezas/${id}`, { version, ...cambios });
}

async function nuevoCampo(datos: Record<string, unknown>) {
  const res = await admin.pedir("POST", "/api/configuracion/campos", { grupo: "Catalogación", ...datos });
  expect(res.status, await res.clone().text()).toBe(201);
  return (await res.json()) as { id: number; clave: string };
}

const camposConError = async (res: Response) => ((await res.json()) as Detalles).detalles?.map((d) => d.campo) ?? [];

describe("piezas: crear", () => {
  it("crea la pieza con sus identificadores y lo audita con el usuario", async () => {
    const id = await crear({
      denominacion: "Retablo ayacuchano",
      identificadores: [{ tipoId: codigoI, valor: "i-000777" }],
    });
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

  it("una pieza sin código I se registra y se lista como pendiente de asignación (RF-06)", async () => {
    const id = await crear({ identificadores: [] });
    const res = await consulta.pedir("GET", `/api/consulta/piezas?sinTipoId=${codigoI}&tamano=100`);
    const ids = ((await res.json()) as { items: { id: number }[] }).items.map((p) => p.id);
    expect(ids).toContain(id);
    const conCodigo = await crear();
    expect(ids).not.toContain(conCodigo);
  });

  it("un código único repetido en otra pieza da 409 y no deja nada a medias", async () => {
    const codigo = `I-${azar()}`;
    await crear({ identificadores: [{ tipoId: codigoI, valor: codigo }] });
    const antes = await pool.query(`select count(*)::int as n from pieza`);
    const res = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: "Otra",
      identificadores: [{ tipoId: codigoI, valor: codigo.toLowerCase() }],
    });
    expect(res.status).toBe(409);
    expect(await camposConError(res)).toEqual(["identificadores.0.valor"]);
    const despues = await pool.query(`select count(*)::int as n from pieza`);
    expect(despues.rows[0].n).toBe(antes.rows[0].n);
  });

  it("valida los datos y devuelve el campo con el error", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: "  ", identificadores: [] });
    expect(res.status).toBe(400);
    expect(await camposConError(res)).toContain("denominacion");
  });

  it("sin el permiso piezas:crear, 403", async () => {
    const res = await consulta.pedir("POST", "/api/piezas", { denominacion: "X", identificadores: [] });
    expect(res.status).toBe(403);
  });
});

describe("piezas: campos de la ficha (RF-01, RF-12)", () => {
  it("guarda cada tipo de campo y la ficha lo devuelve", async () => {
    const tesauro = await admin.pedir("POST", "/api/vocabularios/tesauros", {
      nombre: `Técnicas ${azar()}`,
      fuente: "propio",
    });
    const tesauroId = ((await tesauro.json()) as { id: number }).id;
    const termino = await admin.pedir("POST", `/api/vocabularios/tesauros/${tesauroId}/terminos`, {
      etiqueta: "Tallado",
      padreId: null,
      sinonimos: [],
    });
    const terminoId = ((await termino.json()) as { id: number }).id;
    const tecnica = await nuevoCampo({ etiqueta: `Técnica ${azar()}`, tipo: "termino", tesauroId });
    const peso = await nuevoCampo({ etiqueta: `Peso ${azar()}`, tipo: "numero" });
    const dicc = await pool.query<{ id: number }>(
      `select id::int from diccionario where clave = 'estado_conservacion'`,
    );
    const valor = await admin.pedir("POST", `/api/vocabularios/diccionarios/${dicc.rows[0]!.id}/valores`, {
      etiqueta: `Bueno ${azar()}`,
    });
    const valorId = ((await valor.json()) as { id: number }).id;

    const id = await crear({
      valores: {
        descripcion: "  Máscara de diablada  ",
        fecha_ingreso: "1998-02-28",
        estado_conservacion: valorId,
        [peso.clave]: 1.5,
        [tecnica.clave]: [terminoId],
      },
    });
    const f = await ficha(id);
    expect(f.valores).toEqual({
      descripcion: "Máscara de diablada",
      fecha_ingreso: "1998-02-28",
      estado_conservacion: valorId,
      [peso.clave]: 1.5,
    });
    expect(f.terminos).toEqual([{ campoId: tecnica.id, terminoId, etiqueta: "Tallado", valorOriginal: "Tallado" }]);

    // Quitar el término y vaciar un campo: queda en la auditoría con el valor anterior.
    expect((await editar(id, { valores: { [tecnica.clave]: [], descripcion: "" } })).status).toBe(200);
    const despues = await ficha(id);
    expect(despues.terminos).toEqual([]);
    expect(despues.valores.descripcion).toBeUndefined();
    const edicion = (await auditoriaDe("pieza", id)).at(-1)!;
    expect(edicion.valor_anterior).toMatchObject({
      valores: { descripcion: "Máscara de diablada" },
      terminos: { [tecnica.id]: [terminoId] },
    });
  });

  it("rechaza lo que no cumple el tipo del campo y señala cada campo (RF-12)", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: "Con errores",
      valores: {
        fecha_ingreso: "1998-02-30",
        autor: 5,
        inventado: "x",
        denominacion: "y",
        estado_conservacion: 999999,
      },
    });
    expect(res.status).toBe(422);
    expect((await camposConError(res)).sort()).toEqual([
      "valores.autor",
      "valores.denominacion",
      "valores.estado_conservacion",
      "valores.fecha_ingreso",
      "valores.inventado",
    ]);
  });

  it("un campo obligatorio se exige al crear; al editar no puede vaciarse, pero lo que ya faltaba no bloquea (RF-12, RF-27)", async () => {
    const anterior = await crear(); // existe antes de que el campo sea obligatorio
    const campo = await nuevoCampo({ etiqueta: `Donante ${azar()}`, tipo: "texto", obligatorio: true });
    try {
      const sin = await catalogador.pedir("POST", "/api/piezas", { denominacion: "Sin donante" });
      expect(sin.status).toBe(422);
      expect(await camposConError(sin)).toEqual([`valores.${campo.clave}`]);

      const id = await crear({ valores: { [campo.clave]: "Familia Quispe" } });
      const vaciar = await editar(id, { valores: { [campo.clave]: null } });
      expect(vaciar.status).toBe(422);
      expect(await camposConError(vaciar)).toEqual([`valores.${campo.clave}`]);

      // La pieza que ya no lo tenía se edita, y queda marcada como incompleta en la ficha y en el listado (RF-27).
      expect((await editar(anterior, { denominacion: "Máscara corregida" })).status).toBe(200);
      expect((await ficha(anterior)).faltantes.map((f) => f.clave)).toEqual([campo.clave]);
      const listado = await consulta.pedir("GET", "/api/consulta/piezas?incompletas=si&tamano=100");
      const items = ((await listado.json()) as { items: { id: number; incompleta: boolean }[] }).items;
      expect(items.find((p) => p.id === anterior)).toMatchObject({ incompleta: true });
      expect(items.find((p) => p.id === id)).toBeUndefined();
    } finally {
      await admin.pedir("PATCH", `/api/configuracion/campos/${campo.id}`, { obligatorio: false });
    }
  });

  it("si otra persona guardó la ficha mientras se editaba, da 409 y no pisa sus cambios", async () => {
    const id = await crear({ denominacion: "Original" });
    const version = (await ficha(id)).modificadoEn;
    expect((await editar(id, { denominacion: "Primera edición" })).status).toBe(200);
    const res = await catalogador.pedir("PATCH", `/api/piezas/${id}`, { version, denominacion: "Segunda edición" });
    expect(res.status).toBe(409);
    expect((await ficha(id)).valores).toEqual({});
    const { rows } = await pool.query(`select denominacion from pieza where id = $1`, [id]);
    expect(rows[0].denominacion).toBe("Primera edición");
  });

  it("guarda y audita solo lo que cambió, y si nada cambió no audita", async () => {
    const id = await crear({ denominacion: "Mate burilado" });
    expect((await editar(id, { denominacion: "Mate burilado de Cochas" })).status).toBe(200);
    expect((await auditoriaDe("pieza", id)).at(-1)).toMatchObject({
      operacion: "editar",
      valor_anterior: { denominacion: "Mate burilado" },
      valor_nuevo: { denominacion: "Mate burilado de Cochas" },
    });
    expect((await editar(id, { denominacion: "Mate burilado de Cochas" })).status).toBe(200);
    expect((await auditoriaDe("pieza", id)).map((r) => r.operacion)).toEqual(["crear", "editar"]);
  });

  it("una pieza que no existe da 404", async () => {
    const res = await catalogador.pedir("PATCH", "/api/piezas/999999999", { version: "2020-01-01", denominacion: "X" });
    expect(res.status).toBe(404);
  });
});

describe("piezas: identificadores (RF-03 a RF-05)", () => {
  it("agrega uno nuevo sin tocar los existentes; el código I es único e inmutable", async () => {
    const id = await crear();
    const res = await catalogador.pedir("POST", `/api/piezas/${id}/identificadores`, {
      tipoId: codigoColeccion,
      valor: "TX-12",
    });
    expect(res.status).toBe(201);
    const f = await ficha(id);
    expect(f.identificadores.map((i) => i.tipo)).toEqual(["Código I", "Código de colección"]);

    const otroI = await catalogador.pedir("POST", `/api/piezas/${id}/identificadores`, {
      tipoId: codigoI,
      valor: "I-1",
    });
    expect(otroI.status).toBe(409);
    const codigo = f.identificadores[0]!;
    const cambiar = await catalogador.pedir("PUT", `/api/piezas/${id}/identificadores/${codigo.id}`, { valor: "I-2" });
    expect(cambiar.status).toBe(409);

    const coleccion = f.identificadores[1]!;
    expect(
      (await catalogador.pedir("PUT", `/api/piezas/${id}/identificadores/${coleccion.id}`, { valor: "TX-13" })).status,
    ).toBe(200);
    expect((await auditoriaDe("pieza", id)).at(-1)).toMatchObject({
      valor_anterior: { identificador: { valor: "TX-12" } },
      valor_nuevo: { identificador: { valor: "TX-13" } },
    });
  });

  it("el inmutable se corrige por excepción: con permiso de aprobar y motivo, auditado (RF-05)", async () => {
    const id = await crear();
    const codigo = (await ficha(id)).identificadores[0]!;
    const ruta = `/api/piezas/${id}/identificadores/${codigo.id}/correccion`;
    const nuevo = `I-${azar()}`;
    expect((await catalogador.pedir("POST", ruta, { valor: nuevo, motivo: "Error de digitación" })).status).toBe(403);
    expect((await responsable.pedir("POST", ruta, { valor: nuevo, motivo: "" })).status).toBe(400);
    expect((await responsable.pedir("POST", ruta, { valor: nuevo, motivo: "Error de digitación" })).status).toBe(200);
    expect((await auditoriaDe("pieza", id)).at(-1)).toMatchObject({
      operacion: "corregir",
      usuario_id: responsable.id,
      motivo: "Error de digitación",
      valor_anterior: { identificador: { valor: codigo.valorOriginal } },
      valor_nuevo: { identificador: { valor: nuevo } },
    });
  });

  it("aplica el régimen: el código I no se asigna en comodato, y el régimen no cambia si hay conflicto (RF-04, RF-09)", async () => {
    const res = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: "En comodato",
      regimenId: regimen.Comodato,
      identificadores: [{ tipoId: codigoI, valor: `I-${azar()}` }],
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as Detalles).error).toContain("Comodato");

    const id = await crear({ regimenId: regimen.Propiedad });
    const cambio = await editar(id, { regimenId: regimen.Comodato });
    expect(cambio.status).toBe(422);
    expect(await camposConError(cambio)).toEqual(["regimenId"]);
  });

  it("aplica el formato y asigna el siguiente correlativo (RF-55)", async () => {
    const tipo = await admin.pedir("POST", "/api/configuracion/tipos-identificador", {
      nombre: `Registro ${azar()}`,
      unico: true,
      correlativo: true,
      inmutable: false,
      formato: "^R-[0-9]{4}$",
      formatoEtiqueta: "R- y 4 dígitos",
      regimenIds: Object.values(regimen),
    });
    expect(tipo.status).toBe(201);
    const tipoId = ((await tipo.json()) as { id: number }).id;
    const id = await crear();
    const agregar = (valor?: string) =>
      catalogador.pedir(
        "POST",
        `/api/piezas/${id}/identificadores`,
        valor === undefined ? { tipoId } : { tipoId, valor },
      );

    expect((await agregar()).status).toBe(422); // es el primero: hay que escribirlo
    const malFormato = await agregar("R-12");
    expect(malFormato.status).toBe(422);
    expect(((await malFormato.json()) as Detalles).error).toContain("R- y 4 dígitos");
    expect((await agregar("R-0009")).status).toBe(201);
    const otra = await crear();
    const siguiente = await catalogador.pedir("POST", `/api/piezas/${otra}/identificadores`, { tipoId });
    expect(await siguiente.json()).toMatchObject({ valor: "R-0010" });

    // Un código importado con otra escritura cuenta para el número, pero el siguiente sigue el formato del tipo.
    await pool.query(
      `insert into identificador (pieza_id, tipo_id, valor_original, valor_normalizado, unico, fuente)
       values ($1, $2, 'r 11', 'R11', true, 'lote')`,
      [await crear(), tipoId],
    );
    const tras = await catalogador.pedir("POST", `/api/piezas/${await crear()}/identificadores`, { tipoId });
    expect(await tras.json()).toMatchObject({ valor: "R-0012" });
  });
});

describe("piezas: colecciones y tenencia (RF-07 a RF-09)", () => {
  it("el responsable crea colecciones y subcolecciones; el catalogador no", async () => {
    const nombre = `Textiles ${azar()}`;
    expect((await catalogador.pedir("POST", "/api/colecciones", { nombre })).status).toBe(403);
    const res = await responsable.pedir("POST", "/api/colecciones", { nombre, regimenId: regimen.Propiedad });
    expect(res.status).toBe(201);
    const padre = ((await res.json()) as { id: number }).id;
    expect(await auditoriaDe("coleccion", padre)).toMatchObject([{ operacion: "crear", usuario_id: responsable.id }]);
    const hija = await responsable.pedir("POST", "/api/colecciones", { nombre: "Mantas", padreId: padre });
    const hijaId = ((await hija.json()) as { id: number }).id;

    expect((await responsable.pedir("POST", "/api/colecciones", { nombre: nombre.toUpperCase() })).status).toBe(409);
    const ciclo = await responsable.pedir("PUT", `/api/colecciones/${padre}`, { nombre, padreId: hijaId });
    expect(ciclo.status).toBe(422);

    const lista = (await (await consulta.pedir("GET", "/api/colecciones")).json()) as { id: number; ruta: string }[];
    expect(lista.find((c) => c.id === hijaId)?.ruta).toBe(`${nombre} › Mantas`);
  });

  it("una pieza toma el régimen de su colección si no indica otro, y puede no tener colección (RF-08, RF-09)", async () => {
    const res = await responsable.pedir("POST", "/api/colecciones", {
      nombre: `Cerámica ${azar()}`,
      regimenId: regimen.Comodato,
    });
    const coleccionId = ((await res.json()) as { id: number }).id;
    const id = await crear({ coleccionId, identificadores: [], condicionesUso: "Sin fotografía" });
    const f = await ficha(id);
    expect(f.regimen?.nombre).toBe("Comodato");
    expect(f.coleccion?.id).toBe(coleccionId);
    expect((await ficha(await crear())).coleccion).toBeNull();

    await responsable.pedir("POST", `/api/colecciones/${coleccionId}/estado`, { activo: false });
    const inactiva = await catalogador.pedir("POST", "/api/piezas", { denominacion: "X", coleccionId });
    expect(await camposConError(inactiva)).toEqual(["coleccionId"]);
  });
});

describe("piezas: estado y ubicación (RF-22 a RF-26)", () => {
  it("el estado cambia con motivo obligatorio y queda en el historial", async () => {
    const id = await crear({ estadoId: estado.Almacenado });
    const ruta = `/api/piezas/${id}/estado`;
    expect((await catalogador.pedir("POST", ruta, { estadoId: estado.Exhibido, motivo: "" })).status).toBe(400);
    expect((await catalogador.pedir("POST", ruta, { estadoId: estado.Almacenado, motivo: "Igual" })).status).toBe(409);
    const otroDiccionario = await pool.query<{ id: number }>(
      `select v.id::int from valor_diccionario v join diccionario d on d.id = v.diccionario_id where d.clave <> 'estado_pieza' limit 1`,
    );
    if (otroDiccionario.rows[0])
      expect(
        (await catalogador.pedir("POST", ruta, { estadoId: otroDiccionario.rows[0].id, motivo: "Prueba" })).status,
      ).toBe(422);
    expect(
      (await catalogador.pedir("POST", ruta, { estadoId: estado.Exhibido, motivo: "Muestra temporal" })).status,
    ).toBe(200);

    const f = await ficha(id);
    expect(f.estado?.nombre).toBe("Exhibido");
    expect(f.historialEstado).toMatchObject([
      { anterior: "Almacenado", nuevo: "Exhibido", motivo: "Muestra temporal" },
      { anterior: null, nuevo: "Almacenado" },
    ]);
    expect((await auditoriaDe("pieza", id)).at(-1)).toMatchObject({ motivo: "Muestra temporal" });
    const filtro = await consulta.pedir("GET", `/api/consulta/piezas?estadoId=${estado.Exhibido}&tamano=100`);
    expect(((await filtro.json()) as { items: { id: number }[] }).items.map((p) => p.id)).toContain(id);
  });

  it("el administrador arma el catálogo de ubicaciones con niveles libres; el cambio de ubicación deja historial", async () => {
    const nueva = async (nombre: string, nivel: string, padreId: number | null = null) => {
      const res = await admin.pedir("POST", "/api/ubicaciones", { nombre, nivel, padreId });
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: number }).id;
    };
    expect((await catalogador.pedir("POST", "/api/ubicaciones", { nombre: "X", nivel: "Sede" })).status).toBe(403);
    const sede = await nueva(`Sede ${azar()}`, "Sede");
    const sala = await nueva("Sala 1", "Ambiente", sede);
    const vitrina = await nueva("Vitrina B", "Vitrina", sala);
    const ciclo = await admin.pedir("PUT", `/api/ubicaciones/${sede}`, {
      nombre: "Sede",
      nivel: "Sede",
      padreId: vitrina,
    });
    expect(ciclo.status).toBe(422);

    // Basta el primer nivel (RF-25); después se detalla sin formulario de traslado (RF-26).
    const id = await crear({ ubicacionId: sede });
    expect((await editar(id, { ubicacionId: vitrina })).status).toBe(200);
    const f = await ficha(id);
    expect(f.ubicacion?.nombre).toMatch(/ › Sala 1 › Vitrina B$/);
    expect(f.historialUbicacion).toHaveLength(2);
    expect(f.historialUbicacion[0]).toMatchObject({ nuevo: f.ubicacion?.nombre });

    await admin.pedir("POST", `/api/ubicaciones/${sala}/estado`, { activo: false });
    expect(await camposConError(await editar(id, { ubicacionId: sala }))).toEqual(["ubicacionId"]);
  });
});

describe("piezas: curación (RF-40)", () => {
  it("un registro pendiente pasa a revisión y a validado, con quién lo validó", async () => {
    const id = await crear();
    const ruta = `/api/piezas/${id}/revision`;
    expect((await responsable.pedir("POST", ruta, { revision: "validado" })).status).toBe(409); // no está en curación
    await pool.query(`update pieza set revision = 'pendiente' where id = $1`, [id]);
    expect((await catalogador.pedir("POST", ruta, { revision: "en_revision" })).status).toBe(403);
    expect((await responsable.pedir("POST", ruta, { revision: "en_revision" })).status).toBe(200);
    expect((await responsable.pedir("POST", ruta, { revision: "validado" })).status).toBe(200);
    const f = await ficha(id);
    expect(f).toMatchObject({ revision: "validado", validadoPor: `Prueba ${responsable.usuario}` });
    expect((await auditoriaDe("pieza", id)).at(-1)).toMatchObject({
      valor_anterior: { revision: "en_revision" },
      valor_nuevo: { revision: "validado" },
    });
  });

  it("no valida una ficha incompleta", async () => {
    const id = await crear();
    await pool.query(`update pieza set revision = 'pendiente' where id = $1`, [id]);
    const campo = await nuevoCampo({ etiqueta: `Época exacta ${azar()}`, tipo: "texto", obligatorio: true });
    try {
      const res = await responsable.pedir("POST", `/api/piezas/${id}/revision`, { revision: "validado" });
      expect(res.status).toBe(422);
      expect(((await res.json()) as Detalles).error).toContain("Época exacta");
    } finally {
      await admin.pedir("PATCH", `/api/configuracion/campos/${campo.id}`, { obligatorio: false });
    }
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
    const version = (await ficha(id)).modificadoEn;
    await responsable.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Error de registro" });
    expect((await catalogador.pedir("PATCH", `/api/piezas/${id}`, { version, denominacion: "X" })).status).toBe(409);
    expect((await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).status).toBe(404);

    expect((await responsable.pedir("POST", `/api/piezas/${id}/restaurar`)).status).toBe(200);
    expect((await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).status).toBe(200);
    expect((await auditoriaDe("pieza", id)).map((r) => r.operacion)).toEqual(["crear", "baja", "restaurar"]);
  });
});
