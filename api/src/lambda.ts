// Entrada de AWS Lambda (AWS académica, A-01 y D-24): la misma app, detrás de una Function URL con la respuesta
// en streaming. Sirve también la SPA, porque el Learner Lab no tiene CloudFront.
//
// Los secretos viven en SSM Parameter Store bajo SSM_PREFIX. Se copian a process.env una vez por instancia,
// ANTES de importar la app, porque config.ts lee process.env al cargarse.
import { AwsClient } from "aws4fetch";
import { Hono } from "hono";
import { streamHandle } from "@hono/aws-lambda";

async function cargarSecretos(prefijo: string) {
  const region = process.env.AWS_REGION!;
  const aws = new AwsClient({
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    sessionToken: process.env.AWS_SESSION_TOKEN,
    service: "ssm",
    region,
  });
  let siguiente: string | undefined;
  do {
    const res = await aws.fetch(`https://ssm.${region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "AmazonSSM.GetParametersByPath" },
      body: JSON.stringify({ Path: prefijo, Recursive: true, WithDecryption: true, NextToken: siguiente }),
    });
    if (!res.ok) throw new Error(`SSM GetParametersByPath: HTTP ${res.status}`);
    const pagina = (await res.json()) as { Parameters: { Name: string; Value: string }[]; NextToken?: string };
    // El nombre de la variable es el último tramo: /matp/DB_PASSWORD → DB_PASSWORD.
    for (const p of pagina.Parameters) process.env[p.Name.slice(p.Name.lastIndexOf("/") + 1)] ??= p.Value;
    siguiente = pagina.NextToken;
  } while (siguiente);
}

if (process.env.SSM_PREFIX) await cargarSecretos(process.env.SSM_PREFIX);
const { validarConfig } = await import("./config");
validarConfig();
const { app } = await import("./http/app");
const { servirSpa } = await import("./http/estaticos");

const raiz = new Hono<{ Bindings: { context?: { callbackWaitsForEmptyEventLoop: boolean } } }>();
// Sin esto, con streaming la invocación sigue abierta hasta que el pool de pg cierra sus conexiones ociosas, y
// cada request nuevo crea otra instancia (medido el 2026-10-19: de 25 arranques en frío en 426 invocaciones a 1 en
// 444; plataforma.md, sección 6).
raiz.use("*", async (c, next) => {
  if (c.env.context) c.env.context.callbackWaitsForEmptyEventLoop = false;
  await next();
});
raiz.use("*", servirSpa(`${process.env.LAMBDA_TASK_ROOT ?? "."}/web`));
raiz.route("/", app);

export const handler = streamHandle(raiz);
