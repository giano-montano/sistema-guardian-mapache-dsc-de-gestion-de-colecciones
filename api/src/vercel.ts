// Entrada de Vercel (gratuita, D-11 y D-24): la misma app como función de Node con Fluid compute.
// Todavía no se despliega: existe para que la app no dependa de AWS. El empaquetado (Build Output API) se arma al
// llevar el código a la gratuita (docs/architecture/gratuita/transicion-desde-aws.md).
import { getRequestListener } from "@hono/node-server";
import { attachDatabasePool } from "@vercel/functions";
import { validarConfig } from "./config";
import { pool } from "./compartido/db";
import { app } from "./http/app";

validarConfig();
// Vercel suspende la instancia entre requests: así cierra las conexiones ociosas antes (tabla 6.4 del informe).
attachDatabasePool(pool);

export default getRequestListener(app.fetch);
