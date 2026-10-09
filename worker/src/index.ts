// Worker de medios (D2). Proxy a un bucket PRIVADO de Backblaze B2 (D-12), firmando cada request con
// S3 SigV4 (aws4fetch). No consulta la BD: toda la autorización viene firmada en un JWT HS256 emitido
// por la API (pieza, colección, vigencia, alcance).
//
//   GET /m/<key>?t=<jwt>          lectura   (scope=read; la clave debe estar bajo c/<col>/p/<pieza>/)
//   GET /m/<key>?t=<jwt>&v=thumb  miniatura (<key>.thumb.webp, la genera el navegador al subir)
//   PUT /u/<key>?t=<jwt>          subida    (scope=write; clave exacta, tamaño y tipo firmados)
//
// Límite que importa en Free: 10 ms de CPU por invocación. La verificación HMAC y la firma SigV4 son
// unos pocos HMAC-SHA256 con Web Crypto; el cuerpo pasa en streaming sin tocarlo (UNSIGNED-PAYLOAD).
// Las miniaturas ya no se hacen aquí: Cloudflare Images pide suscripción (observado el 2026-10-08).
// El egress de B2 hacia Cloudflare es gratis (socio de la Bandwidth Alliance).
//
// Además, un Cron Trigger (wrangler.jsonc) hace GET a KEEPALIVE_URL (el /health de Render, que no toca
// la BD) para que Render no apague la instancia en el horario del museo. Es una práctica tolerada:
// se documenta como riesgo, no como garantía.
import { AwsClient } from "aws4fetch";

export interface Env {
  MEDIA_TOKEN_SECRET: string;
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_BUCKET_MEDIA: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
  ALLOWED_ORIGINS?: string;
  KEEPALIVE_URL?: string;
}

let cachedS3: { id: string; client: AwsClient } | undefined;
function s3(env: Env) {
  if (!cachedS3 || cachedS3.id !== env.S3_ACCESS_KEY_ID)
    cachedS3 = {
      id: env.S3_ACCESS_KEY_ID,
      client: new AwsClient({ accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, service: "s3", region: env.S3_REGION }),
    };
  return cachedS3.client;
}
const objectUrl = (env: Env, key: string) => `${env.S3_ENDPOINT.replace(/\/$/, "")}/${env.S3_BUCKET_MEDIA}/${key.split("/").map(encodeURIComponent).join("/")}`;
// Headers del origen que se devuelven al navegador (el resto, como x-amz-*, se descarta).
const PASS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

interface Claims {
  sub: string;
  col: string;
  scope: "read" | "write";
  exp: number;
  key?: string;
  max?: number;
  ct?: string;
}

const enc = new TextEncoder();
let cachedKey: { secret: string; key: CryptoKey } | undefined;

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function verify(token: string | null, secret: string): Promise<Claims | null> {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    // Solo HS256: rechaza "none" y cualquier otro algoritmo (ataque clásico de confusión de alg).
    if (header.alg !== "HS256") return null;
    if (!cachedKey || cachedKey.secret !== secret)
      cachedKey = { secret, key: await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]) };
    const ok = await crypto.subtle.verify("HMAC", cachedKey.key, b64urlToBytes(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as Claims;
    if (typeof claims.exp !== "number" || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

const deny = (status: number, msg: string, cors: Record<string, string>) =>
  new Response(JSON.stringify({ error: msg }), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors } });

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, PUT", "access-control-allow-headers": "content-type", vary: "origin" };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const t0 = Date.now();
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const m = url.pathname.match(/^\/(m|u)\/(.+)$/);
    if (!m) return deny(404, "no encontrado", cors);
    const [, kind, rawKey] = m;
    const key = decodeURIComponent(rawKey);
    if (key.includes("..")) return deny(400, "clave inválida", cors);

    const tv = Date.now();
    const claims = await verify(url.searchParams.get("t"), env.MEDIA_TOKEN_SECRET);
    const verifyMs = Date.now() - tv;
    if (!url.searchParams.get("t")) return deny(401, "falta el token", cors);
    if (!claims) return deny(403, "token inválido o vencido", cors);
    const prefix = `c/${claims.col}/p/${claims.sub}/`;

    if (kind === "m" && req.method === "GET") {
      if (claims.scope !== "read") return deny(403, "alcance incorrecto", cors);
      if (!key.startsWith(prefix)) return deny(403, "la clave no corresponde a la pieza del token", cors);
      const objectKey = url.searchParams.get("v") === "thumb" ? `${key}.thumb.webp` : key;
      // Se reenvían Range e If-None-Match: el navegador recibe 206/304 sin bajar la foto entera.
      const fwd: Record<string, string> = {};
      for (const h of ["range", "if-none-match", "if-modified-since"]) {
        const v = req.headers.get(h);
        if (v) fwd[h] = v;
      }
      const tr = Date.now();
      const signed = await s3(env).sign(objectUrl(env, objectKey), { method: "GET", headers: fwd });
      const signMs = Date.now() - tr;
      const res = await fetch(signed);
      const originMs = Date.now() - tr;
      if (res.status === 404) return deny(404, "no existe", cors);
      if (![200, 206, 304].includes(res.status)) return deny(502, `origen respondió ${res.status}`, cors);
      const headers = new Headers(cors);
      for (const h of PASS) {
        const v = res.headers.get(h);
        if (v) headers.set(h, v);
      }
      // Privado: el navegador puede cachear unos minutos, ningún CDN compartido.
      headers.set("cache-control", "private, max-age=300");
      headers.set("server-timing", `verify;dur=${verifyMs}, sign;dur=${signMs}, origin;dur=${originMs}, total;dur=${Date.now() - t0}`);
      return new Response(res.status === 304 ? null : res.body, { status: res.status, headers });
    }

    if (kind === "u" && req.method === "PUT") {
      if (claims.scope !== "write") return deny(403, "alcance incorrecto", cors);
      if (key !== claims.key || !key.startsWith(prefix)) return deny(403, "la clave no es la firmada", cors);
      const len = Number(req.headers.get("content-length") ?? NaN);
      if (!Number.isFinite(len)) return deny(411, "falta content-length", cors);
      if (claims.max !== undefined && len > claims.max) return deny(413, "más grande que lo firmado", cors);
      const ct = req.headers.get("content-type") ?? "";
      if (claims.ct && ct !== claims.ct) return deny(415, "tipo distinto al firmado", cors);
      if (!req.body) return deny(400, "cuerpo vacío", cors);
      const tp = Date.now();
      // Cuerpo en streaming con longitud fija (S3 exige Content-Length) y sin hash del contenido.
      const { readable, writable } = new FixedLengthStream(len);
      const pipe = req.body.pipeTo(writable);
      const signed = await s3(env).sign(objectUrl(env, key), {
        method: "PUT",
        headers: { "content-type": ct, "x-amz-content-sha256": "UNSIGNED-PAYLOAD" },
      });
      const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: readable });
      await pipe;
      const putMs = Date.now() - tp;
      if (!res.ok) return deny(502, `origen respondió ${res.status}: ${(await res.text()).slice(0, 200)}`, cors);
      return new Response(JSON.stringify({ key, size: len, etag: res.headers.get("etag") }), {
        status: 201,
        headers: { "content-type": "application/json", "server-timing": `verify;dur=${verifyMs}, put;dur=${putMs}`, ...cors },
      });
    }
    return deny(405, "método no permitido", cors);
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    if (!env.KEEPALIVE_URL) return;
    const t0 = Date.now();
    const r = await fetch(env.KEEPALIVE_URL, { headers: { "user-agent": "mapache-keepalive" } });
    // Queda en Observability (o `npx wrangler tail`): la instancia debe repetirse entre pings.
    console.log(JSON.stringify({ keepalive: r.status, ms: Date.now() - t0, instance: r.headers.get("x-instance-id") }));
  },
} satisfies ExportedHandler<Env>;
