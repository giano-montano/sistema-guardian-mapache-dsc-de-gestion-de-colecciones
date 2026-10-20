// Entrada de Node (D-24): el desarrollo local (`pnpm dev`) y el plan B de la gratuita (Render).
// En local, la SPA la sirve Vite (puerto 5173) y reenvía /api aquí. Con SPA_DIR=../web/dist, esta misma entrada
// sirve también la SPA, como en Render.
import "./compartido/cargar-env";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { config, validarConfig } from "./config";
import { pool } from "./compartido/db";
import { app } from "./http/app";
import { servirSpa } from "./http/estaticos";

validarConfig();

const raiz = new Hono();
if (process.env.SPA_DIR) raiz.use("*", servirSpa(process.env.SPA_DIR));
raiz.route("/", app);

const servidor = serve({ fetch: raiz.fetch, port: config.puerto }, (info) => {
  console.log(`API en http://localhost:${info.port}/api (OpenAPI en /api/openapi.json)`);
});

// Render manda SIGTERM al redesplegar: se cierra el servidor y el pool en orden.
const cerrar = () => {
  servidor.close();
  void pool.end().finally(() => process.exit(0));
};
process.on("SIGTERM", cerrar);
process.on("SIGINT", cerrar);
