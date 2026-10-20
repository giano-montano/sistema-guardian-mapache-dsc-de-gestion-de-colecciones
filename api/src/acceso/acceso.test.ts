import { beforeAll, describe, expect, it } from "vitest";
import { auditoriaDe, azar, idDeRol, iniciarSesion, sesionDe } from "../../test/ayudas";
import { pool } from "../compartido/db";

type Sesion = Awaited<ReturnType<typeof sesionDe>>;
let admin: Sesion;

beforeAll(async () => {
  admin = await sesionDe("admin");
});

describe("acceso: usuarios (RF-51)", () => {
  it("el administrador crea un usuario, que puede iniciar sesión; el alta queda auditada sin la contraseña", async () => {
    const usuario = `nuevo_${azar()}`;
    const contrasena = `una-clave-larga-${azar()}`;
    const res = await admin.pedir("POST", "/api/acceso/usuarios", {
      nombre: "Nueva Persona",
      usuario,
      contrasena,
      rolId: await idDeRol("consulta"),
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(await iniciarSesion(usuario, contrasena)).not.toBeNull();
    const [alta] = await auditoriaDe("usuario", id);
    expect(alta).toMatchObject({ operacion: "crear", usuario_id: admin.id });
    expect(JSON.stringify(alta)).not.toContain(contrasena);
  });

  it("un usuario repetido da 409", async () => {
    const datos = {
      nombre: "X",
      usuario: `rep_${azar()}`,
      contrasena: "una-clave-larga-1",
      rolId: await idDeRol("consulta"),
    };
    expect((await admin.pedir("POST", "/api/acceso/usuarios", datos)).status).toBe(201);
    expect((await admin.pedir("POST", "/api/acceso/usuarios", datos)).status).toBe(409);
  });

  it("sin permisos de seguridad, 403", async () => {
    const catalogador = await sesionDe("catalogador");
    expect((await catalogador.pedir("GET", "/api/acceso/usuarios")).status).toBe(403);
  });

  it("un usuario desactivado pierde su sesión y no puede volver a entrar", async () => {
    const otro = await sesionDe("consulta");
    expect((await admin.pedir("PATCH", `/api/acceso/usuarios/${otro.id}`, { activo: false })).status).toBe(200);
    expect((await otro.pedir("GET", "/api/sesion")).status).toBe(401);
    expect(await iniciarSesion(otro.usuario, otro.contrasena)).toBeNull();
    expect((await auditoriaDe("usuario", otro.id)).map((r) => r.operacion)).toEqual(["crear", "desactivar"]);
  });
});

describe("acceso: siempre queda un administrador activo (RF-53)", () => {
  it("no deja desactivar ni quitar el rol al último administrador", async () => {
    // Deja un solo administrador activo: el de esta prueba.
    await pool.query(
      `update "user" set activo = false
        where id <> $1 and rol_id = (select id from rol where nombre = 'Administrador del sistema')`,
      [admin.id],
    );
    const desactivar = await admin.pedir("PATCH", `/api/acceso/usuarios/${admin.id}`, { activo: false });
    expect(desactivar.status).toBe(409);
    const quitarRol = await admin.pedir("PATCH", `/api/acceso/usuarios/${admin.id}`, {
      rolId: await idDeRol("consulta"),
    });
    expect(quitarRol.status).toBe(409);
    expect((await admin.pedir("GET", "/api/sesion")).status).toBe(200);
  });
});
