import { describe, expect, it } from "vitest";
import { getMigrations } from "better-auth/db/migration";
import { crearUsuarioDePrueba, iniciarSesion, ipAlAzar, pedir, sesionDe } from "../../test/ayudas";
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

  it("/api/salud responde sin sesión", async () => {
    expect((await pedir("GET", "/api/salud")).status).toBe(200);
  });

  it("las tablas de BetterAuth de la migración son las que espera su versión instalada", async () => {
    // Si falla tras subir BetterAuth: agrega lo que falta en una migración nueva (ver compileMigrations()).
    const { toBeCreated, toBeAdded } = await getMigrations(auth.options);
    expect({ toBeCreated, toBeAdded }).toEqual({ toBeCreated: [], toBeAdded: [] });
  });
});
