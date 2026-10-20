// Entrada de AWS Lambda (AWS académica, D-19): la MISMA app Hono, servida por una Function URL con la
// respuesta en streaming (streamHandle). Igual que en Vercel, no hay "al arrancar": la reanudación de
// lotes cortados va en GET /imports/:id (config.import.resumeOnRead).
//
// Dos cosas propias de esta entrada:
//   1. Los secretos viven en SSM Parameter Store (SecureString) bajo SSM_PREFIX y se leen UNA vez, al
//      iniciar la instancia, antes de importar la app (config.ts lee process.env al cargarse).
//   2. La API sirve también los estáticos de la SPA (web/), en el mismo origen: no hay CloudFront.
import { Hono } from "hono";
import { streamHandle } from "hono/aws-lambda";
import { serveStatic } from "@hono/node-server/serve-static";
import { AwsClient } from "aws4fetch";

const t0 = performance.now();

/** Copia a process.env los parámetros de SSM bajo `prefix` (el nombre de la variable es el último tramo). */
async function cargarSecretos(prefix: string) {
  const region = process.env.AWS_REGION!;
  const aws = new AwsClient({
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    sessionToken: process.env.AWS_SESSION_TOKEN,
    service: "ssm",
    region,
  });
  let nextToken: string | undefined;
  let n = 0;
  do {
    const res = await aws.fetch(`https://ssm.${region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "AmazonSSM.GetParametersByPath" },
      body: JSON.stringify({ Path: prefix, Recursive: true, WithDecryption: true, NextToken: nextToken }),
    });
    if (!res.ok) throw new Error(`SSM GetParametersByPath: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const page = (await res.json()) as { Parameters: { Name: string; Value: string }[]; NextToken?: string };
    for (const p of page.Parameters) {
      const name = p.Name.slice(p.Name.lastIndexOf("/") + 1);
      process.env[name] ??= p.Value;
      n++;
    }
    nextToken = page.NextToken;
  } while (nextToken);
  return n;
}

const prefix = process.env.SSM_PREFIX;
const secretos = prefix ? await cargarSecretos(prefix) : 0;
const tSecretos = performance.now();
const { assertServerConfig } = await import("./config.js");
assertServerConfig();
const { app } = await import("./app.js");

const raiz = new Hono();
// Los archivos con hash no cambian: caché inmutable. index.html se revalida siempre.
raiz.use("/assets/*", async (c, next) => {
  await next();
  if (c.res.ok) c.header("cache-control", "public, max-age=31536000, immutable");
});
raiz.get("/assets/*", serveStatic({ root: "./web" }));
raiz.get("/", serveStatic({ path: "./web/index.html" }));
raiz.route("/", app);

console.log(
  JSON.stringify({
    level: "info",
    msg: "lambda init",
    ssmParams: secretos,
    ssmMs: Math.round(tSecretos - t0),
    initMs: Math.round(performance.now() - t0),
  }),
);

export const handler = streamHandle(raiz);
