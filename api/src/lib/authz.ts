// Autorización en el servidor (RNF-08) y visibilidad de campos por rol (RF-57).
import type { Context, MiddlewareHandler } from "hono";
import { auth, type Role } from "../auth.js";
import { config } from "../config.js";
import { pool, q } from "./db.js";
import { timed } from "./metrics.js";

export interface Principal {
  userId: string;
  email: string;
  role: Role;
  grants: number[] | "all";
  hidden: Set<string>;
}

declare module "hono" {
  interface ContextVariableMap {
    principal: Principal;
  }
}

/** Exige sesión. Una sola ida a la BD para permisos y campos ocultos (además de la sesión, salvo cookieCache). */
export const requireUser: MiddlewareHandler = async (c, next) => {
  const session = await timed("auth", () => auth.api.getSession({ headers: c.req.raw.headers }));
  if (!session) return c.json({ error: "no autenticado" }, 401);
  const role = ((session.user as { role?: string }).role ?? "consulta") as Role;
  const { rows } = await timed("authz", () =>
    q<{ grants: number[]; hidden: string[] }>(
      pool,
      `select array(select collection_id from user_collection_grant where user_id = $1) as grants,
              array(select field_key from role_hidden_field where role = $2) as hidden`,
      [session.user.id, role],
      "authz",
    ),
  );
  c.set("principal", {
    userId: session.user.id,
    email: session.user.email,
    role,
    grants: role === "admin" ? "all" : rows[0].grants.map(Number),
    hidden: new Set(rows[0].hidden),
  });
  await next();
};

export const requireRole =
  (...roles: Role[]): MiddlewareHandler =>
  async (c, next) => {
    if (!roles.includes(c.get("principal").role)) return c.json({ error: "sin permiso" }, 403);
    await next();
  };

/** Endpoints del lab (siembra, verificación, estadísticas): token aparte, nunca la sesión de un usuario. */
export const requireLabToken: MiddlewareHandler = async (c, next) => {
  if (!config.labAdminToken || c.req.header("x-lab-token") !== config.labAdminToken) return c.json({ error: "lab token" }, 403);
  await next();
};

export const requireInternalToken: MiddlewareHandler = async (c, next) => {
  if (!config.internalTaskToken || c.req.header("x-internal-token") !== config.internalTaskToken)
    return c.json({ error: "internal token" }, 403);
  await next();
};

/** Fragmento SQL para filtrar por colecciones permitidas. Devuelve [condición, parámetro]. */
export function grantFilter(p: Principal, alias = "p", paramIndex: number): [string, unknown[]] {
  if (p.grants === "all") return ["true", []];
  return [`${alias}.collection_id = any($${paramIndex}::bigint[])`, [p.grants]];
}

/** Quita de fields y source_data las claves ocultas para el rol (RF-57). */
export function redact<T extends { fields?: Record<string, unknown>; source_data?: Record<string, unknown> }>(p: Principal, row: T): T {
  if (!p.hidden.size) return row;
  const strip = (o?: Record<string, unknown>) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !p.hidden.has(k))) : o);
  return { ...row, fields: strip(row.fields), source_data: strip(row.source_data) };
}

export const principal = (c: Context) => c.get("principal");
