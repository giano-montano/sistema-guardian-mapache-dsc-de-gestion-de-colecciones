// Pruebas del componente `adjuntos`. La API solo firma URL, sin hablar con el bucket: por eso corren sin bucket. Se
// verifica lo que la firma fija (clave de la pieza, método, vigencia, tipo y tamaño) y la auditoría de cada escritura.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
type Firmada = { clave: string; url: string; cabeceras: Record<string, string>; miniatura: Firmada | null };
type Adjunto = {
  id: number;
  principal: boolean;
  orden: number;
  url: string;
  urlMiniatura: string | null;
  tipo: string | null;
};
type Adjuntos = { vigencia: number; fotos: Adjunto[]; documentos: Adjunto[] };

let admin: Sesion;
let catalogador: Sesion;
let responsable: Sesion;
let consulta: Sesion;
let vistaFrontal: number;
let actaDeIngreso: number;

beforeAll(async () => {
  [admin, catalogador, responsable, consulta] = await Promise.all([
    sesionDe("admin"),
    sesionDe("catalogador"),
    sesionDe("responsable"),
    sesionDe("consulta"),
  ]);
  const valor = async (clave: string, etiqueta: string) => {
    const { rows } = await pool.query<{ id: number }>(`select id::int from diccionario where clave = $1`, [clave]);
    const res = await admin.pedir("POST", `/api/vocabularios/diccionarios/${rows[0]!.id}/valores`, { etiqueta });
    return ((await res.json()) as { id: number }).id;
  };
  vistaFrontal = await valor("tipo_vista", `Frontal ${azar()}`);
  actaDeIngreso = await valor("tipo_documento", `Acta ${azar()}`);
});

async function nuevaPieza() {
  const res = await catalogador.pedir("POST", "/api/piezas", { denominacion: `Retablo ${azar()}` });
  return ((await res.json()) as { id: number }).id;
}

const subida = (piezaId: number, datos: Record<string, unknown>, quien: Sesion = catalogador) =>
  quien.pedir("POST", `/api/adjuntos/piezas/${piezaId}/subidas`, datos);

/** Pide la subida y registra el archivo, como lo hace la SPA después de subirlo al bucket. */
async function adjuntar(piezaId: number, clase: "foto" | "documento", extra: Record<string, unknown> = {}) {
  const tipoContenido = clase === "foto" ? "image/jpeg" : "application/pdf";
  const firmada = (await (await subida(piezaId, { clase, tipoContenido, bytes: 1000 })).json()) as Firmada;
  const res = await catalogador.pedir("POST", `/api/adjuntos/piezas/${piezaId}`, {
    clase,
    clave: firmada.clave,
    nombreArchivo: clase === "foto" ? "frente.jpg" : "acta de ingreso.pdf",
    tipoContenido,
    bytes: 1000,
    ...extra,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

const adjuntos = async (piezaId: number, quien: Sesion = consulta) =>
  (await (await quien.pedir("GET", `/api/adjuntos/piezas/${piezaId}`)).json()) as Adjuntos;

describe("adjuntos: subida directa al bucket (A-03, RNF-12)", () => {
  it("firma un PUT con la clave de la pieza, el tipo y el tamaño, y la miniatura de la foto", async () => {
    const piezaId = await nuevaPieza();
    const res = await subida(piezaId, {
      clase: "foto",
      tipoContenido: "image/png",
      bytes: 123_456,
      bytesMiniatura: 9000,
    });
    expect(res.status).toBe(200);
    const f = (await res.json()) as Firmada;
    expect(f.clave).toMatch(new RegExp(`^p/${piezaId}/fotos/[0-9a-f-]{36}\\.png$`));
    expect(f.cabeceras).toEqual({ "content-type": "image/png" });
    const url = new URL(f.url);
    expect(url.pathname).toContain(f.clave);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    // El tipo y el tamaño van firmados: el bucket rechaza un archivo distinto del pedido.
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect(f.miniatura?.clave).toBe(`${f.clave}.min.webp`);
  });

  it("rechaza los tipos no admitidos, los archivos muy grandes, y a quien no puede editar", async () => {
    const piezaId = await nuevaPieza();
    expect((await subida(piezaId, { clase: "foto", tipoContenido: "application/pdf", bytes: 10 })).status).toBe(400);
    expect((await subida(piezaId, { clase: "documento", tipoContenido: "image/jpeg", bytes: 30_000_000 })).status).toBe(
      422,
    );
    expect((await subida(piezaId, { clase: "foto", tipoContenido: "image/jpeg", bytes: 10 }, consulta)).status).toBe(
      403,
    );
    expect((await subida(999_999_999, { clase: "foto", tipoContenido: "image/jpeg", bytes: 10 })).status).toBe(404);
  });

  it("no registra una clave de otra pieza ni una inventada", async () => {
    const piezaId = await nuevaPieza();
    const otra = await nuevaPieza();
    const firmada = (await (
      await subida(otra, { clase: "foto", tipoContenido: "image/jpeg", bytes: 10 })
    ).json()) as Firmada;
    const registrar = (clave: string) =>
      catalogador.pedir("POST", `/api/adjuntos/piezas/${piezaId}`, {
        clase: "foto",
        clave,
        nombreArchivo: "x.jpg",
        tipoContenido: "image/jpeg",
        bytes: 10,
      });
    expect((await registrar(firmada.clave)).status).toBe(422);
    expect((await registrar(`p/${piezaId}/fotos/../../otra.jpg`)).status).toBe(422);
    expect((await registrar(`p/${piezaId}/documentos/${randomUUID()}.jpg`)).status).toBe(422);
    // La extensión de la clave sale del tipo firmado: se rechaza un tipo distinto (aquí, .png registrado como JPEG).
    expect((await registrar(`p/${piezaId}/fotos/${randomUUID()}.png`)).status).toBe(422);
  });
});

describe("adjuntos: fotografías (RF-10)", () => {
  it("la primera foto queda como principal; se listan en orden con URL de lectura de corta vida", async () => {
    const piezaId = await nuevaPieza();
    const primera = await adjuntar(piezaId, "foto", { tipoId: vistaFrontal, conMiniatura: true });
    const segunda = await adjuntar(piezaId, "foto");
    const { vigencia, fotos } = await adjuntos(piezaId);
    expect(fotos.map((f) => [f.id, f.principal])).toEqual([
      [primera, true],
      [segunda, false],
    ]);
    expect(fotos[0]!.tipo).toMatch(/^Frontal/);
    expect(new URL(fotos[0]!.url).searchParams.get("X-Amz-Expires")).toBe(String(vigencia));
    expect(fotos[0]!.urlMiniatura).toContain(".min.webp");
    expect(fotos[1]!.urlMiniatura).toBeNull();

    const [registro] = (await auditoriaDe("pieza", piezaId)).filter((r) => r.operacion === "editar");
    expect(registro).toMatchObject({
      usuario_id: catalogador.id,
      valor_nuevo: { foto: { id: primera, principal: true } },
    });
  });

  it("se reordenan, se elige otra principal, y una sola es principal", async () => {
    const piezaId = await nuevaPieza();
    const [a, b, c] = [
      await adjuntar(piezaId, "foto"),
      await adjuntar(piezaId, "foto"),
      await adjuntar(piezaId, "foto"),
    ];
    const ordenar = (ids: number[]) => catalogador.pedir("PUT", `/api/adjuntos/piezas/${piezaId}/orden`, { ids });
    expect((await ordenar([c, a])).status).toBe(409); // falta una
    expect((await ordenar([c, a, b])).status).toBe(200);
    expect((await adjuntos(piezaId)).fotos.map((f) => f.id)).toEqual([c, a, b]);

    expect((await catalogador.pedir("POST", `/api/adjuntos/piezas/${piezaId}/${b}/principal`)).status).toBe(200);
    const fotos = (await adjuntos(piezaId)).fotos;
    expect(fotos.filter((f) => f.principal).map((f) => f.id)).toEqual([b]);
    expect((await auditoriaDe("pieza", piezaId)).at(-1)).toMatchObject({
      valor_anterior: { fotoPrincipal: a },
      valor_nuevo: { fotoPrincipal: b },
    });
  });

  it("retirar exige motivo, conserva la referencia y la principal pasa a la siguiente foto", async () => {
    const piezaId = await nuevaPieza();
    const [a, b] = [await adjuntar(piezaId, "foto"), await adjuntar(piezaId, "foto")];
    const retirar = (motivo: string) =>
      catalogador.pedir("POST", `/api/adjuntos/piezas/${piezaId}/${a}/retiro`, { motivo });
    expect((await retirar("")).status).toBe(400);
    expect((await retirar("Foto desenfocada")).status).toBe(200);
    expect((await adjuntos(piezaId)).fotos.map((f) => [f.id, f.principal])).toEqual([[b, true]]);
    const { rows } = await pool.query(`select retirado_motivo from adjunto where id = $1`, [a]);
    expect(rows[0].retirado_motivo).toBe("Foto desenfocada");
    expect((await auditoriaDe("pieza", piezaId)).at(-1)).toMatchObject({
      operacion: "baja",
      motivo: "Foto desenfocada",
    });
    expect((await retirar("Otra vez")).status).toBe(404);
  });

  it("el tipo de vista sale de su diccionario", async () => {
    const piezaId = await nuevaPieza();
    const firmada = (await (
      await subida(piezaId, { clase: "foto", tipoContenido: "image/jpeg", bytes: 10 })
    ).json()) as Firmada;
    const res = await catalogador.pedir("POST", `/api/adjuntos/piezas/${piezaId}`, {
      clase: "foto",
      clave: firmada.clave,
      nombreArchivo: "x.jpg",
      tipoContenido: "image/jpeg",
      bytes: 10,
      tipoId: actaDeIngreso, // es de tipo_documento
    });
    expect(res.status).toBe(422);
  });
});

describe("adjuntos: documentos (RF-11)", () => {
  it("se registran con tipo, fecha y descripción, y se descargan con su nombre", async () => {
    const piezaId = await nuevaPieza();
    const id = await adjuntar(piezaId, "documento", {
      tipoId: actaDeIngreso,
      fecha: "1995-03-14",
      descripcion: "Acta",
    });
    const [doc] = (await adjuntos(piezaId)).documentos;
    expect(doc).toMatchObject({ id, fecha: "1995-03-14", principal: false });
    expect(new URL(doc!.url).searchParams.get("response-content-disposition")).toBe(
      "attachment; filename*=UTF-8''acta%20de%20ingreso.pdf",
    );

    const cambio = await catalogador.pedir("PATCH", `/api/adjuntos/piezas/${piezaId}/${id}`, { fecha: "1995-03-15" });
    expect(cambio.status).toBe(200);
    expect((await auditoriaDe("pieza", piezaId)).at(-1)).toMatchObject({
      valor_anterior: { documento: { id, fecha: "1995-03-14" } },
      valor_nuevo: { documento: { id, fecha: "1995-03-15" } },
    });
    const foto = await adjuntar(piezaId, "foto");
    expect(
      (await catalogador.pedir("PATCH", `/api/adjuntos/piezas/${piezaId}/${foto}`, { fecha: "2000-01-01" })).status,
    ).toBe(422);
  });

  it("los de una pieza dada de baja solo los ve quien puede restaurarla", async () => {
    const piezaId = await nuevaPieza();
    await adjuntar(piezaId, "documento");
    await responsable.pedir("POST", `/api/piezas/${piezaId}/baja`, { motivo: "Duplicada" });
    expect((await consulta.pedir("GET", `/api/adjuntos/piezas/${piezaId}`)).status).toBe(404);
    expect((await adjuntos(piezaId, responsable)).documentos).toHaveLength(1);
  });
});

describe("adjuntos: logo de la institución (RF-59)", () => {
  it("el administrador sube y fija el logo; queda auditado", async () => {
    expect(
      (
        await catalogador.pedir("POST", "/api/adjuntos/institucion/logo/subida", {
          tipoContenido: "image/png",
          bytes: 10,
        })
      ).status,
    ).toBe(403);
    const res = await admin.pedir("POST", "/api/adjuntos/institucion/logo/subida", {
      tipoContenido: "image/png",
      bytes: 2048,
    });
    const { clave } = (await res.json()) as { clave: string };
    expect(clave).toMatch(/^institucion\/logo\/[0-9a-f-]{36}\.png$/);
    expect((await admin.pedir("PUT", "/api/adjuntos/institucion/logo", { clave: "p/1/fotos/x.png" })).status).toBe(422);
    expect((await admin.pedir("PUT", "/api/adjuntos/institucion/logo", { clave })).status).toBe(200);

    const logo = (await (await consulta.pedir("GET", "/api/adjuntos/institucion/logo")).json()) as { url: string };
    expect(new URL(logo.url).pathname).toContain(clave);
    expect((await auditoriaDe("institucion", "logo")).at(-1)).toMatchObject({ valor_nuevo: { logo: clave } });
  });
});
