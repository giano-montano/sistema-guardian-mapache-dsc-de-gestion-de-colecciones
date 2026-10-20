// Medios (D2, E4) y subida de fotos (E9). La API autoriza y firma; los bytes nunca pasan por ella:
//   lectura:  JWT HS256 → Worker → B2 firmado con S3 (el Worker no consulta la BD).
//   subida A: URL prefirmada S3 (PUT directo a B2, bucket privado).
//   subida B: JWT de escritura → PUT al Worker → B2.
// Miniaturas: Cloudflare Images pide suscripción (2026-10-08), así que las genera el navegador y las
// sube como un objeto más: POST /media/upload con thumb_of=<clave original> → <clave>.thumb.webp.
import { Hono } from "hono";
import { SignJWT } from "jose";
import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import { grantFilter, principal, requireRole, requireUser } from "../lib/authz.js";
import { pool, q } from "../lib/db.js";
import { timed } from "../lib/metrics.js";
import { presign, s3Configured } from "../lib/s3.js";

export const media = new Hono();
media.use("*", requireUser);

const key = () => new TextEncoder().encode(config.media.tokenSecret);
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

async function pieceCollection(c: Parameters<typeof principal>[0], pieceId: number) {
  const p = principal(c);
  const [cond, params] = grantFilter(p, "p", 2);
  const { rows } = await q<{ collection_id: number | null }>(pool, `select p.collection_id from piece p where p.id = $1 and p.deleted_at is null and ${cond}`, [
    pieceId,
    ...params,
  ]);
  return rows[0];
}

export async function signMediaToken(claims: { sub: string; col: string; scope: "read" | "write"; key?: string; max?: number; ct?: string }, ttl = config.media.ttlSeconds) {
  return new SignJWT({ col: claims.col, scope: claims.scope, key: claims.key, max: claims.max, ct: claims.ct })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttl)
    .sign(key());
}

/** POST /media/token {piece_id} → URLs de lectura con token de corta vida para todas las fotos de la pieza. */
media.post("/token", async (c) => {
  const { piece_id } = (await c.req.json()) as { piece_id: number };
  const pc = await pieceCollection(c, piece_id);
  if (!pc) return c.json({ error: "no existe o sin permiso" }, 404);
  const { rows } = await q<{ r2_key: string; kind: string }>(pool, `select r2_key, kind from media_object where piece_id = $1 order by id`, [piece_id]);
  // AWS académica (D-21): sin Worker, una URL prefirmada de lectura por objeto. S3 valida la firma.
  if (config.media.readMode === "presigned") {
    const items = await timed("sign", () =>
      Promise.all(rows.map(async (r) => ({ kind: r.kind, url: await presign("GET", config.s3.bucketMedia, r.r2_key, config.media.ttlSeconds) }))),
    );
    return c.json({ expires_in: config.media.ttlSeconds, items });
  }
  const token = await timed("sign", () => signMediaToken({ sub: String(piece_id), col: String(pc.collection_id ?? 0), scope: "read" }));
  return c.json({
    token,
    expires_in: config.media.ttlSeconds,
    items: rows.map((r) => ({ kind: r.kind, url: `${config.media.workerUrl}/m/${r.r2_key}?t=${token}` })),
  });
});

/** POST /media/upload {piece_id, content_type, bytes, filename, path: presigned|worker, thumb_of?} */
media.post("/upload", requireRole("admin", "catalogador"), async (c) => {
  const b = (await c.req.json()) as { piece_id: number; content_type: string; bytes: number; filename?: string; path?: "presigned" | "worker"; thumb_of?: string };
  if (!ALLOWED.includes(b.content_type)) return c.json({ error: `tipo no permitido: ${b.content_type}` }, 415);
  if (b.bytes > config.media.maxUploadBytes) return c.json({ error: "archivo demasiado grande" }, 413);
  const pc = await pieceCollection(c, b.piece_id);
  if (!pc) return c.json({ error: "no existe o sin permiso" }, 404);
  const prefix = `c/${pc.collection_id ?? 0}/p/${b.piece_id}/`;
  if (b.thumb_of && (!b.thumb_of.startsWith(prefix) || b.thumb_of.endsWith(".thumb.webp") || b.content_type !== "image/webp"))
    return c.json({ error: "miniatura: la original debe ser de la pieza y la miniatura, image/webp" }, 400);
  // Tope propio (ver config.media.quotaBytes): lo registrado más lo que se va a subir.
  const { rows: used } = await q<{ bytes: number }>(pool, `select coalesce(sum(bytes), 0)::bigint as bytes from media_object`);
  if (Number(used[0].bytes) + b.bytes > config.media.quotaBytes)
    return c.json({ error: "se alcanzó el tope de almacenamiento de fotos", used_bytes: Number(used[0].bytes), quota_bytes: config.media.quotaBytes }, 507);
  const ext = b.content_type.split("/")[1].replace("jpeg", "jpg");
  const objectKey = b.thumb_of ? `${b.thumb_of}.thumb.webp` : `${prefix}${randomUUID()}.${ext}`;
  const path = b.path ?? "presigned";

  if (path === "worker") {
    const token = await signMediaToken({ sub: String(b.piece_id), col: String(pc.collection_id ?? 0), scope: "write", key: objectKey, max: b.bytes, ct: b.content_type }, 600);
    return c.json({ path, key: objectKey, method: "PUT", url: `${config.media.workerUrl}/u/${objectKey}?t=${token}`, headers: { "content-type": b.content_type } });
  }
  if (!s3Configured()) return c.json({ error: "faltan S3_ENDPOINT / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY" }, 500);
  // Tipo y tamaño exacto van firmados: B2 rechaza (403) otro tipo u otro tamaño, así el tope no se salta.
  const url = await presign("PUT", config.s3.bucketMedia, objectKey, 600, { "content-type": b.content_type, "content-length": String(b.bytes) });
  return c.json({ path, key: objectKey, method: "PUT", url, headers: { "content-type": b.content_type } });
});

/** POST /media/complete {piece_id, key, bytes, content_type, kind, path} — registra la referencia (RNF-12). */
media.post("/complete", requireRole("admin", "catalogador"), async (c) => {
  const b = (await c.req.json()) as { piece_id: number; key: string; bytes: number; content_type: string; kind?: string; path?: string };
  const pc = await pieceCollection(c, b.piece_id);
  if (!pc || !b.key.startsWith(`c/${pc.collection_id ?? 0}/p/${b.piece_id}/`)) return c.json({ error: "clave no corresponde a la pieza" }, 400);
  const kind = b.key.endsWith(".thumb.webp") ? "thumb" : (b.kind ?? "original");
  const { rows } = await q(
    pool,
    `insert into media_object (piece_id, r2_key, kind, content_type, bytes, upload_path) values ($1, $2, $3, $4, $5, $6)
     on conflict (r2_key) do nothing returning id`,
    [b.piece_id, b.key, kind, b.content_type, b.bytes, b.path ?? null],
  );
  return c.json({ id: rows[0]?.id ?? null });
});
