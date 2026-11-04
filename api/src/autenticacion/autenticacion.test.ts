import { describe, expect, it } from "vitest";
import { getMigrations } from "better-auth/db/migration";
import { pool } from "../compartido/db";
import { azar, crearUsuarioDePrueba, iniciarSesion, ipAlAzar, pedir, sesionDe } from "../../test/ayudas";
import { auth } from "./auth";

describe("autenticacion", () => {
  it("inicia sesión con usuario y contraseña y devuelve los permisos del rol", async () => {
    const s = await sesionDe("catalogador");
    const res = await s.pedir("GET", "/api/sesion");
    expect(res.status).toBe(200);
    const sesion = (await res.json()) as { rol: string; permisos: string[] };
    expect(sesion.rol).toBe("Catalogador");
    expect(sesion.permisos).toContain("piezas:crear");
    expect(sesion.permisos).not.toContain("seguridad:ver");
  });

  it("rechaza una contraseña equivocada", async () => {
    const u = await crearUsuarioDePrueba("consulta");
    expect(await iniciarSesion(u.usuario, "otra-contrasena-cualquiera")).toBeNull();
  });

  it("limita los intentos de inicio de sesión por IP", async () => {
    const ip = ipAlAzar();
    const intento = () =>
      pedir("POST", "/api/auth/sign-in/username", { username: "nadie", password: "no-importa-cual" }, undefined, ip);
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push((await intento()).status);
    expect(estados).toContain(429);
  });

  it("sin sesión, la API responde 401", async () => {
    expect((await pedir("GET", "/api/sesion")).status).toBe(401);
    expect((await pedir("GET", "/api/consulta/piezas")).status).toBe(401);
  });

  it("el alta pública de usuarios está cerrada (RF-51)", async () => {
    const res = await pedir("POST", "/api/auth/sign-up/email", {
      email: "x@example.com",
      password: "una-contrasena-larga",
      name: "x",
    });
    expect(res.ok).toBe(false);
  });

  it("de BetterAuth solo se exponen el inicio y el cierre de sesión: lo demás escribiría sin auditoría (D-17)", async () => {
    const s = await sesionDe("consulta");
    const rutas = [
      ["/api/auth/update-user", { name: "Otro nombre", username: `renombrado_${azar()}` }],
      ["/api/auth/change-password", { currentPassword: s.contrasena, newPassword: "otra-contrasena-larga" }],
      ["/api/auth/sign-in/email", { email: `${s.usuario}@usuarios.invalid`, password: s.contrasena }],
    ] as const;
    for (const [ruta, cuerpo] of rutas) expect((await s.pedir("POST", ruta, cuerpo)).status, ruta).toBe(404);

    const { rows } = await pool.query(`select name, username from "user" where id = $1`, [s.id]);
    expect(rows[0]).toEqual({ name: `Prueba ${s.usuario}`, username: s.usuario });
    expect(await iniciarSesion(s.usuario, s.contrasena)).not.toBeNull();
    expect((await s.pedir("POST", "/api/auth/sign-out", {})).status).toBe(200);
    expect((await s.pedir("GET", "/api/sesion")).status).toBe(401);
  });

  it("/api/salud responde sin sesión", async () => {
    expect((await pedir("GET", "/api/salud")).status).toBe(200);
  });

  it("las tablas de BetterAuth de la migración son las que espera su versión instalada", async () => {
    // Si falla tras subir BetterAuth: agrega lo que falta en una migración nueva (ver compileMigrations()).
    const { toBeCreated, toBeAdded } = await getMigrations(auth.options);
    expect({ toBeCreated, toBeAdded }).toEqual({ toBeCreated: [], toBeAdded: [] });
  });
});

describe("autenticacion: cambiar la propia contraseña (RF-50)", () => {
  it("con la actual correcta la cambia, cierra las demás sesiones y lo audita", async () => {
    const s = await sesionDe("consulta");
    const otraCookie = await iniciarSesion(s.usuario, s.contrasena);
    const nueva = `mi-clave-nueva-${azar()}`;
    const res = await s.pedir("POST", "/api/sesion/contrasena", { actual: s.contrasena, nueva });
    expect(res.status).toBe(200);
    expect((await s.pedir("GET", "/api/sesion")).status).toBe(200);
    expect((await pedir("GET", "/api/sesion", undefined, otraCookie!)).status).toBe(401);
    expect(await iniciarSesion(s.usuario, nueva)).not.toBeNull();
    const { rows } = await pool.query(
      `select operacion, usuario_id from auditoria where entidad = 'usuario' and registro_id = $1 order by id desc limit 1`,
      [s.id],
    );
    expect(rows[0]).toEqual({ operacion: "cambiar_contrasena", usuario_id: s.id });
  });

  it("con la actual equivocada no cambia nada", async () => {
    const s = await sesionDe("consulta");
    const res = await s.pedir("POST", "/api/sesion/contrasena", {
      actual: "no-es-la-mia-123",
      nueva: `otra-${azar()}-xyz`,
    });
    expect(res.status).toBe(400);
    expect(await iniciarSesion(s.usuario, s.contrasena)).not.toBeNull();
  });
});

describe("autenticacion: límite de intentos al cambiar la contraseña", () => {
  it("tras cinco intentos con la actual equivocada, rechaza incluso la correcta", async () => {
    const s = await sesionDe("consulta");
    const intento = (actual: string) =>
      s.pedir("POST", "/api/sesion/contrasena", { actual, nueva: `nueva-${azar()}-xyz` });
    for (let i = 0; i < 5; i++) expect((await intento("equivocada-123")).status).toBe(400);
    expect((await intento(s.contrasena)).status).toBe(403);
    // Seis verificaciones de hash scrypt (lentas a propósito): con la máquina cargada pasan de los 5 s por omisión.
  }, 30_000);
});
