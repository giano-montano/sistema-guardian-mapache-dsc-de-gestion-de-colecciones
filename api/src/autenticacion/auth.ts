// Componente `autenticacion` (RF-50): BetterAuth con su hash por defecto (decisión cerrada).
// Inicio de sesión con usuario y contraseña (plugin `username`). El alta pública está cerrada: los usuarios los
// crea un administrador desde `acceso` (RF-51).
// Las tablas de BetterAuth están escritas a mano en api/migrations/0001_base.sql; una prueba de
// `autenticacion.test.ts` falla si una versión nueva de BetterAuth espera otra cosa.
// De sus rutas, http/app.ts solo expone el inicio y el cierre de sesión (D-17).
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { username } from "better-auth/plugins";
import { config } from "../config";
import { pool } from "../compartido/db";

export const auth = betterAuth({
  database: pool,
  secret: config.auth.secreto,
  baseURL: config.auth.url,
  basePath: "/api/auth",
  emailAndPassword: { enabled: true, disableSignUp: true },
  plugins: [username({ displayUsername: false })],
  session: {
    // Sesiones largas: cada inicio de sesión gasta CPU en el hash, y la gratuita tiene 4 h de CPU al mes.
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  // Sin proceso de larga vida, el contador en memoria sería uno por instancia: va en la BD (tabla 6.4).
  rateLimit: { enabled: true, storage: "database" },
  advanced: {
    // Por defecto BetterAuth inspecciona la BD en cada instancia nueva, y eso alarga el arranque en frío (RNF-04).
    // Lo verifica una vez la prueba de autenticacion.test.ts, en el CI.
    database: { validateSchema: false },
    useSecureCookies: config.auth.url.startsWith("https://"),
    // Detrás de la Function URL o de Vercel, la IP del cliente viene en este header.
    ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
  },
  databaseHooks: {
    session: {
      create: {
        // Un usuario desactivado no inicia sesión (RF-51). `activo` es una columna propia, no de BetterAuth.
        before: async (sesion) => {
          const { rows } = await pool.query<{ activo: boolean }>(`select activo from "user" where id = $1`, [
            sesion.userId,
          ]);
          if (!rows[0]?.activo) throw new APIError("FORBIDDEN", { message: "Usuario desactivado" });
        },
      },
    },
  },
});
