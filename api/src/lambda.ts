// Entrada de AWS Lambda (AWS académica, D-19): la MISMA app Hono, servida por una Function URL con la
// respuesta en streaming (streamHandle). Igual que en Vercel, no hay "al arrancar": la reanudación de
// lotes cortados va en GET /imports/:id (config.import.resumeOnRead).
//
// Dos cosas propias de esta entrada:
//   1. Los secretos viven en SSM Parameter Store (SecureString) bajo SSM_PREFIX y se leen UNA vez, al
//      iniciar la instancia, antes de importar la app (config.ts lee process.env al cargarse).
//   2. La API sirve también los estáticos de la SPA (web/), en el mismo origen: no hay CloudFront.
import { readdirSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { gzipSync } from "node:zlib";
import { Hono, type Context } from "hono";
import { streamHandle } from "hono/aws-lambda";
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
// Sin esto, con la respuesta en streaming la invocación sigue abierta hasta que el event loop queda vacío:
// el pool de pg cierra sus conexiones ociosas a los 30 s, así que cada request ocupaba la instancia ~30 s y
// el siguiente creaba otra (arranque en frío). Medido el 2026-10-19: 426 invocaciones, duración p50 30,5 s y
// 25 arranques en frío. Es el equivalente de attachDatabasePool en Vercel (informe, tabla 6.4).
raiz.use("*", async (c, next) => {
  const ctx = (c.env as { context?: { callbackWaitsForEmptyEventLoop: boolean } } | undefined)?.context;
  if (ctx) ctx.callbackWaitsForEmptyEventLoop = false;
  await next();
});
// Estáticos de la SPA desde memoria y comprimidos: se leen una vez al iniciar y salen en una sola escritura.
// (Con serveStatic, el bundle de 300 KB tardó ~5 s justo después de desplegar, con instancias nuevas; no se
// aisló si la causa era serveStatic o el arranque. En memoria y en caliente, 227 KB con gzip salen en ~135 ms.)
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const estaticos = new Map<string, { gz: Buffer; tipo: string; inmutable: boolean }>();
for (const f of ["index.html", ...readdirSync("./web/assets").map((a) => `assets/${a}`)])
  estaticos.set(`/${f}`, { gz: gzipSync(readFileSync(`./web/${f}`)), tipo: TIPOS[extname(f)] ?? "application/octet-stream", inmutable: f.startsWith("assets/") });
const servir = (ruta: string) => (c: Context) => {
  const e = estaticos.get(ruta);
  if (!e) return c.notFound();
  // Los archivos con hash no cambian: caché inmutable. index.html se revalida siempre.
  c.header("cache-control", e.inmutable ? "public, max-age=31536000, immutable" : "no-cache");
  c.header("content-type", e.tipo);
  c.header("content-encoding", "gzip");
  c.header("vary", "accept-encoding");
  return c.body(new Uint8Array(e.gz));
};
raiz.get("/", servir("/index.html"));
raiz.get("/assets/*", (c) => servir(c.req.path)(c));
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
