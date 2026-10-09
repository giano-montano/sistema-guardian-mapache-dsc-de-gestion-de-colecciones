// BetterAuth con su hash por defecto (decisión cerrada). En 1.7.7 es scrypt de node:crypto
// (N=16384, r=16 → ~32 MiB por hash, en el threadpool de libuv): se mide su CPU y RAM en E1.
import { betterAuth } from "better-auth";
import { config } from "./config.js";
import { pool } from "./lib/db.js";

export const ROLES = ["admin", "catalogador", "consulta"] as const;
export type Role = (typeof ROLES)[number];

export const auth = betterAuth({
  database: pool,
  secret: config.auth.secret || "dev-only-secret-dev-only-secret-0000",
  baseURL: config.auth.url,
  basePath: "/api/auth",
  trustedOrigins: config.auth.trustedOrigins,
  emailAndPassword: { enabled: true, autoSignIn: false },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "consulta", input: false },
    },
  },
  session: {
    // Con cookieCache la sesión se valida sin ir a la BD durante maxAge segundos: es una perilla
    // de E1 porque cambia cuántos viajes a la BD hace cada búsqueda.
    cookieCache: { enabled: config.auth.cookieCache, maxAge: 300 },
  },
  advanced: {
    // El bench no es un navegador: cookies sin Secure en local, con Secure detrás de HTTPS.
    useSecureCookies: config.auth.url.startsWith("https://"),
    // Sin esto, detrás del proxy de Render o Vercel todo el tráfico cae en un solo cubo del rate limit.
    ipAddress: { ipAddressHeaders: config.auth.ipHeaders },
  },
});
