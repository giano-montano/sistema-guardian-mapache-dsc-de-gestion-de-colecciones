import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, iniciarSesion, pedir, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;
let catalogador: Sesion;

beforeAll(async () => {
  [admin, catalogador] = await Promise.all([sesionDe("admin"), sesionDe("catalogador")]);
});

async function crearRol(permisos: string[], descripcion: string | null = null) {
  const res = await admin.pedir("POST", "/api/acceso/roles", { nombre: `Rol ${azar()}`, descripcion, permisos });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** Un usuario nuevo con ese rol, con la sesión iniciada. */
async function usuarioConRol(rolId: number) {
  const usuario = `rol_${azar()}`;
  const contrasena = `clave-de-prueba-${azar()}`;
  const res = await admin.pedir("POST", "/api/acceso/usuarios", { nombre: "Con rol", usuario, contrasena, rolId });
  expect(res.status).toBe(201);
  const cookie = (await iniciarSesion(usuario, contrasena))!;
  return (metodo: string, ruta: string, cuerpo?: unknown) => pedir(metodo, ruta, cuerpo, cookie);
}

describe("acceso: roles y permisos por acción (RF-52)", () => {
  it("un rol nuevo solo permite sus acciones, y el alta queda auditada", async () => {
    const rolId = await crearRol(["consulta:ver", "piezas:ver"], "Solo mira");
    const pedirComo = await usuarioConRol(rolId);
    expect((await pedirComo("GET", "/api/consulta/piezas")).status).toBe(200);
    expect((await pedirComo("POST", "/api/piezas", { denominacion: "X", identificadores: [] })).status).toBe(403);
    expect((await pedirComo("GET", "/api/acceso/usuarios")).status).toBe(403);
    expect(await auditoriaDe("rol", rolId)).toMatchObject([
      { operacion: "crear", usuario_id: admin.id, valor_nuevo: { permisos: ["consulta:ver", "piezas:ver"] } },
    ]);
  });

  it("editar los permisos cambia lo que el usuario puede hacer y audita lo agregado y lo quitado", async () => {
    const rolId = await crearRol(["consulta:ver", "piezas:ver"]);
    const pedirComo = await usuarioConRol(rolId);
    const nombre = `Editado ${azar()}`;
    const res = await admin.pedir("PUT", `/api/acceso/roles/${rolId}`, {
      nombre,
      descripcion: null,
      permisos: ["consulta:ver", "piezas:crear"],
    });
    expect(res.status).toBe(200);
    expect((await pedirComo("POST", "/api/piezas", { denominacion: "Con permiso", identificadores: [] })).status).toBe(
      201,
    );
    expect((await auditoriaDe("rol", rolId)).at(-1)).toMatchObject({
      operacion: "editar",
      valor_anterior: { permisos: ["piezas:ver"] },
      valor_nuevo: { nombre, permisos: ["piezas:crear"] },
    });
  });

  it("un nombre repetido da 409 y un permiso inexistente, 400", async () => {
    const res = await admin.pedir("POST", "/api/acceso/roles", { nombre: "Catalogador", permisos: [] });
    expect(res.status).toBe(409);
    const malo = await admin.pedir("POST", "/api/acceso/roles", { nombre: `X ${azar()}`, permisos: ["piezas:borrar"] });
    expect(malo.status).toBe(400);
  });

  it("sin seguridad:crear, 403", async () => {
    expect((await catalogador.pedir("POST", "/api/acceso/roles", { nombre: "X", permisos: [] })).status).toBe(403);
  });

  it("no deja quitarle la administración al rol del último administrador (RF-53)", async () => {
    const { rows } = await pool.query<{ id: number; permisos: string[] }>(
      `select r.id::int, array(select p.modulo || ':' || p.accion from permiso p where p.rol_id = r.id) as permisos
         from rol r where r.nombre = 'Administrador del sistema'`,
    );
    const rol = rows[0]!;
    const res = await admin.pedir("PUT", `/api/acceso/roles/${rol.id}`, {
      nombre: "Administrador del sistema",
      descripcion: "Configura el sistema y administra usuarios y roles",
      permisos: rol.permisos.filter((p) => p !== "seguridad:editar"),
    });
    expect(res.status).toBe(409);
    expect((await admin.pedir("GET", "/api/acceso/usuarios")).status).toBe(200);
  });
});

describe("acceso: visibilidad de campos por rol (RF-57)", () => {
  it("un campo oculto no aparece en la ficha ni se puede buscar por él; las fotos ocultas no se listan", async () => {
    const rolId = await crearRol(["consulta:ver", "piezas:ver", "piezas:aprobar"]);
    const res = await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, {
      ocultos: ["autor", "regimen_tenencia", "fotos"],
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await auditoriaDe("rol", rolId)).at(-1)).toMatchObject({
      valor_anterior: { ocultos: [] },
      valor_nuevo: { ocultos: ["autor", "fotos", "regimen_tenencia"] },
    });

    const autor = `Autor oculto ${azar()}`;
    const creada = await catalogador.pedir("POST", "/api/piezas", {
      denominacion: "Con autor",
      identificadores: [],
      valores: { autor },
      condicionesUso: "Sin fotografía",
    });
    const { id } = (await creada.json()) as { id: number };
    await pool.query(
      `insert into adjunto (pieza_id, clase, clave, nombre_archivo, tipo_contenido, bytes, subido_por)
       values ($1, 'foto', $2, 'x.jpg', 'image/jpeg', 10, $3)`,
      [id, `p/${id}/fotos/${azar()}.jpg`, catalogador.id],
    );

    const pedirComo = await usuarioConRol(rolId);
    const ficha = (await (await pedirComo("GET", `/api/consulta/piezas/${id}`)).json()) as Record<string, unknown>;
    expect(ficha.valores).toEqual({});
    expect(ficha).toMatchObject({ regimen: null, condicionesUso: null });
    expect((await pedirComo("GET", `/api/consulta/piezas?campo=autor%3A${encodeURIComponent(autor)}`)).status).toBe(
      400,
    );
    const adjuntos = (await (await pedirComo("GET", `/api/adjuntos/piezas/${id}`)).json()) as { fotos: unknown[] };
    expect(adjuntos.fotos).toEqual([]);
    // El historial de la pieza tampoco muestra el autor.
    const historial = JSON.stringify(await (await pedirComo("GET", `/api/auditoria/piezas/${id}`)).json());
    expect(historial).not.toContain(autor);
    expect(historial).not.toContain("Sin fotografía");

    // Para los demás roles, nada cambia.
    const otra = (await (await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).json()) as {
      valores: Record<string, unknown>;
    };
    expect(otra.valores.autor).toBe(autor);
  });

  it("no deja ocultar la denominación ni un campo que no existe", async () => {
    const rolId = await crearRol(["consulta:ver"]);
    for (const ocultos of [["denominacion"], ["no_existe"]])
      expect((await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos })).status).toBe(400);
  });

  it("sin configuracion:editar, 403", async () => {
    const rolId = await crearRol(["consulta:ver"]);
    const res = await catalogador.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: [] });
    expect(res.status).toBe(403);
  });
});

describe("acceso: lo oculto tampoco se cambia (RF-57)", () => {
  it("quien edita la ficha sin ver el autor no lo borra al guardar", async () => {
    const rolId = await crearRol(["consulta:ver", "piezas:ver", "piezas:editar"]);
    await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: ["autor", "coleccion"] });
    const coleccionId = (
      (await (await admin.pedir("POST", "/api/colecciones", { nombre: `Oculta ${azar()}` })).json()) as {
        id: number;
      }
    ).id;
    const autor = `Autor ${azar()}`;
    const { id } = (await (
      await catalogador.pedir("POST", "/api/piezas", {
        denominacion: "Antes",
        identificadores: [],
        coleccionId,
        valores: { autor },
      })
    ).json()) as { id: number };

    const pedirComo = await usuarioConRol(rolId);
    const res = await pedirComo("PATCH", `/api/piezas/${id}`, {
      denominacion: "Después",
      coleccionId: null,
      valores: { autor: null },
    });
    expect(res.status).toBe(200);
    const ficha = (await (await catalogador.pedir("GET", `/api/consulta/piezas/${id}`)).json()) as {
      denominacion: string;
      valores: Record<string, unknown>;
      coleccion: { id: number } | null;
    };
    expect(ficha).toMatchObject({ denominacion: "Después", valores: { autor }, coleccion: { id: coleccionId } });
  });
});

describe("acceso: las fotos ocultas tampoco se cambian (RF-57)", () => {
  it("quien no ve las fotos no las puede retirar ni ordenar", async () => {
    const rolId = await crearRol(["consulta:ver", "piezas:ver", "piezas:editar"]);
    await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: ["fotos"] });
    const { id } = (await (
      await catalogador.pedir("POST", "/api/piezas", { denominacion: "Con foto", identificadores: [] })
    ).json()) as { id: number };
    const { rows } = await pool.query<{ id: number }>(
      `insert into adjunto (pieza_id, clase, clave, nombre_archivo, tipo_contenido, bytes, subido_por)
       values ($1, 'foto', $2, 'x.jpg', 'image/jpeg', 10, $3) returning id::int`,
      [id, `p/${id}/fotos/${azar()}.jpg`, catalogador.id],
    );
    const fotoId = rows[0]!.id;
    const pedirComo = await usuarioConRol(rolId);
    expect(
      (await pedirComo("POST", `/api/adjuntos/piezas/${id}/${fotoId}/retiro`, { motivo: "No sirve" })).status,
    ).toBe(404);
    expect((await pedirComo("PUT", `/api/adjuntos/piezas/${id}/orden`, { ids: [fotoId] })).status).toBe(404);
  });

  it("al registrar, no se exige un campo obligatorio que el rol no ve: la pieza queda incompleta", async () => {
    const campo = await admin.pedir("POST", "/api/configuracion/campos", {
      grupo: "Catalogación",
      etiqueta: `Oculto obligatorio ${azar()}`,
      tipo: "texto",
      obligatorio: true,
    });
    const { id: campoId, clave } = (await campo.json()) as { id: number; clave: string };
    try {
      const rolId = await crearRol(["consulta:ver", "piezas:ver", "piezas:crear"]);
      await admin.pedir("PUT", `/api/acceso/roles/${rolId}/visibilidad`, { ocultos: [clave] });
      const pedirComo = await usuarioConRol(rolId);
      const res = await pedirComo("POST", "/api/piezas", { denominacion: "Sin el oculto", identificadores: [] });
      expect(res.status, await res.clone().text()).toBe(201);
      const { id } = (await res.json()) as { id: number };
      const { rowCount } = await pool.query(`select 1 from pieza_faltante where pieza_id = $1 and clave = $2`, [
        id,
        clave,
      ]);
      expect(rowCount).toBe(1);
    } finally {
      await admin.pedir("PATCH", `/api/configuracion/campos/${campoId}`, { obligatorio: false });
    }
  });
});
