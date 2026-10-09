// Entrada de Vercel (D-11): la MISMA app Hono, exportada como función de Node (Fluid compute).
// Sin servidor propio ni "al arrancar": la reanudación de lotes cortados va en GET /imports/:id
// (config.import.resumeOnRead). El empaquetado lo arma infra/vercel/build-output.mjs.
import { getRequestListener } from "@hono/node-server";
import { app } from "./app.js";
import { assertServerConfig } from "./config.js";

assertServerConfig();

export default getRequestListener(app.fetch);
