// Worker de medios (D2). Proxy a un bucket R2 PRIVADO. No consulta la BD: toda la autorización
// viene firmada en un JWT HS256 emitido por la API (pieza, colección, vigencia, alcance).
//
//   GET /m/<key>?t=<jwt>        lectura   (scope=read; la clave debe estar bajo c/<col>/p/<pieza>/)
//   GET /m/<key>?t=<jwt>&v=thumb  miniatura generada en la subida (<key>.thumb.webp)
//   PUT /u/<key>?t=<jwt>[&thumb=1] subida  (scope=write; clave exacta, tamaño y tipo firmados)
//
// Límite que importa en Free: 10 ms de CPU por invocación. La verificación HMAC con Web Crypto y el
// streaming de R2 casi no consumen CPU; la miniatura sí, y se mide aparte (Server-Timing).
//
// Además, un Cron Trigger (wrangler.jsonc) hace GET a KEEPALIVE_URL (el /health de Render, que no toca
// la BD) para que Render no apague la instancia en el horario del museo. Es una práctica tolerada:
// se documenta como riesgo, no como garantía.
export interface Env {
  MEDIA: R2Bucket;
  IMAGES?: ImagesBinding;
  MEDIA_TOKEN_SECRET: string;
  ALLOWED_ORIGINS?: string;
  THUMB_WIDTH?: string;
  KEEPALIVE_URL?: string;
}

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
      const tr = Date.now();
      const obj = await env.MEDIA.get(objectKey, { onlyIf: req.headers, range: req.headers });
      const r2Ms = Date.now() - tr;
      if (!obj) return deny(404, "no existe", cors);
      const headers = new Headers(cors);
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      // Privado: el navegador puede cachear unos minutos, ningún CDN compartido.
      headers.set("cache-control", "private, max-age=300");
      headers.set("server-timing", `verify;dur=${verifyMs}, r2;dur=${r2Ms}, total;dur=${Date.now() - t0}`);
      if (!("body" in obj)) return new Response(null, { status: 304, headers });
      const status = req.headers.has("range") && obj.range ? 206 : 200;
      return new Response(obj.body, { status, headers });
    }

    if (kind === "u" && req.method === "PUT") {
      if (claims.scope !== "write") return deny(403, "alcance incorrecto", cors);
      if (key !== claims.key || !key.startsWith(prefix)) return deny(403, "la clave no es la firmada", cors);
      const len = Number(req.headers.get("content-length") ?? NaN);
      if (!Number.isFinite(len)) return deny(411, "falta content-length", cors);
      if (claims.max !== undefined && len > claims.max) return deny(413, "más grande que lo firmado", cors);
      const ct = req.headers.get("content-type") ?? "";
      if (claims.ct && ct !== claims.ct) return deny(415, "tipo distinto al firmado", cors);
      const tp = Date.now();
      const put = await env.MEDIA.put(key, req.body, { httpMetadata: { contentType: ct } });
      const putMs = Date.now() - tp;
      let thumbMs = -1;
      let thumbError = "";
      if (url.searchParams.get("thumb") === "1" && env.IMAGES) {
        const tt = Date.now();
        try {
          const src = await env.MEDIA.get(key);
          if (src) {
            const out = await env.IMAGES.input(src.body)
              .transform({ width: Number(env.THUMB_WIDTH ?? 400) })
              .output({ format: "image/webp", quality: 80 });
            const res = out.response();
            await env.MEDIA.put(`${key}.thumb.webp`, await res.arrayBuffer(), { httpMetadata: { contentType: "image/webp" } });
          }
        } catch (e) {
          thumbError = (e as Error).message;
        }
        thumbMs = Date.now() - tt;
      }
      return new Response(JSON.stringify({ key, size: put?.size, etag: put?.etag, thumbMs, thumbError: thumbError || undefined }), {
        status: 201,
        headers: { "content-type": "application/json", "server-timing": `verify;dur=${verifyMs}, r2put;dur=${putMs}, thumb;dur=${thumbMs}`, ...cors },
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
