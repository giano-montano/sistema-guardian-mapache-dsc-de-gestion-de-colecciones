// Ayudas para las pruebas de integración: crean usuarios, inician sesión y llaman a la app sin levantar un servidor.
import { randomBytes } from "node:crypto";
import { pool, transaccion } from "../src/compartido/db";
import { crearUsuario } from "../src/acceso/usuarios";
import { app } from "../src/http/app";

export const ROLES = {
  admin: "Administrador del sistema",
  responsable: "Responsable de colecciones",
  catalogador: "Catalogador",
  consulta: "Consulta",
} as const;

export const azar = () => randomBytes(4).toString("hex");

export async function idDeRol(rol: keyof typeof ROLES) {
  const { rows } = await pool.query<{ id: number }>(`select id from rol where nombre = $1`, [ROLES[rol]]);
  return rows[0]!.id;
}

export async function crearUsuarioDePrueba(rol: keyof typeof ROLES) {
  const usuario = `${rol}_${azar()}`;
  const contrasena = `clave-de-prueba-${azar()}`;
  const id = await transaccion(async (tx) =>
    crearUsuario(tx, { nombre: `Prueba ${usuario}`, usuario, contrasena, rolId: await idDeRol(rol) }, null),
  );
  return { id, usuario, contrasena };
}

/** Un cliente con la sesión iniciada: `pedir("GET", "/api/...")` devuelve el Response. */
export async function sesionDe(rol: keyof typeof ROLES) {
  const u = await crearUsuarioDePrueba(rol);
  const cookie = await iniciarSesion(u.usuario, u.contrasena);
  if (!cookie) throw new Error(`No se pudo iniciar sesión como ${u.usuario}`);
  return { ...u, pedir: (metodo: string, ruta: string, cuerpo?: unknown) => pedir(metodo, ruta, cuerpo, cookie) };
}

/** IP inventada: el rate limit de BetterAuth cuenta los intentos de inicio de sesión por IP. */
export const ipAlAzar = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 255)).join(".")}`;

export async function iniciarSesion(usuario: string, contrasena: string, ip = ipAlAzar()): Promise<string | null> {
  const res = await pedir(
    "POST",
    "/api/auth/sign-in/username",
    { username: usuario, password: contrasena },
    undefined,
    ip,
  );
  if (!res.ok) return null;
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

export function pedir(metodo: string, ruta: string, cuerpo?: unknown, cookie?: string, ip?: string) {
  const headers: Record<string, string> = { origin: "http://localhost:5173" };
  if (cookie) headers.cookie = cookie;
  if (ip) headers["x-forwarded-for"] = ip;
  if (cuerpo !== undefined) headers["content-type"] = "application/json";
  return app.request(ruta, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
}

export async function auditoriaDe(entidad: string, registroId: string | number) {
  const { rows } = await pool.query<{
    operacion: string;
    usuario_id: string | null;
    valor_anterior: Record<string, unknown> | null;
    valor_nuevo: Record<string, unknown> | null;
    motivo: string | null;
  }>(
    `select operacion, usuario_id, valor_anterior, valor_nuevo, motivo from auditoria
      where entidad = $1 and registro_id = $2 order by id`,
    [entidad, String(registroId)],
  );
  return rows;
}
