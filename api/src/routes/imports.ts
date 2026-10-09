import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { config, type ImportMode } from "../config.js";
import { requireInternalToken, requireRole, requireUser } from "../lib/authz.js";
import { pool, q } from "../lib/db.js";
import { objectUrl, presign, s3, s3Configured } from "../lib/s3.js";
import { classifyBatch, approveBatch, runBatch, stageBatch, mergeStats } from "../import/pipeline.js";
import { dispatchApply, runInThread } from "../import/runner.js";

export const imports = new Hono();

const FORMATS: Record<string, string> = { xlsx: "xlsx", xls: "xls" };

/**
 * POST /imports/upload-url {filename, bytes} → URL prefirmada para subir el Excel directo a B2.
 * Vercel corta todo cuerpo de más de 4,5 MB (FUNCTION_PAYLOAD_TOO_LARGE) y un Excel de 20 000 filas
 * pesa ~10 MB, así que el archivo no pasa por la API. Se usa igual en Render: un solo camino.
 * La regla de ciclo de vida del bucket borra imports/ a los pocos días (infra/b2/setup.ts).
 */
imports.post("/upload-url", requireUser, requireRole("admin", "catalogador"), async (c) => {
  if (!s3Configured()) return c.json({ error: "sin almacenamiento S3: use la subida multipart" }, 501);
  const b = (await c.req.json()) as { filename: string; bytes: number };
  const ext = b.filename.split(".").pop()?.toLowerCase() ?? "";
  if (!FORMATS[ext]) return c.json({ error: `formato no soportado: .${ext}. Use .xlsx o .xls` }, 415);
  if (b.bytes > config.import.maxUploadBytes) return c.json({ error: "archivo demasiado grande" }, 413);
  const key = `imports/${randomUUID()}.${ext}`;
  const url = await presign("PUT", config.s3.bucketMedia, key, 900, { "content-type": "application/octet-stream", "content-length": String(b.bytes) });
  return c.json({ key, method: "PUT", url, headers: { "content-type": "application/octet-stream" } });
});

/** Lee el archivo del request: multipart (campo 'file') o JSON {key, filename} subido antes a B2. */
async function receiveFile(c: { req: { header(n: string): string | undefined; formData(): Promise<FormData>; json(): Promise<unknown> } }) {
  if ((c.req.header("content-type") ?? "").includes("application/json")) {
    const b = (await c.req.json()) as { key?: string; filename?: string };
    if (!b.key?.startsWith("imports/") || b.key.includes("..")) return { error: "clave inválida" as const };
    const res = await s3().fetch(objectUrl(config.s3.bucketMedia, b.key));
    if (!res.ok) return { error: `no se pudo leer el archivo subido (${res.status})` as const };
    const bytes = Buffer.from(await res.arrayBuffer());
    return { name: b.filename || b.key.split("/").pop()!, size: bytes.length, bytes, via: "s3" };
  }
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "falta el archivo (campo 'file')" as const };
  return { name: file.name, size: file.size, bytes: Buffer.from(await file.arrayBuffer()), via: "multipart" };
}

/**
 * POST /imports  (multipart: file | JSON: {key, filename})  → crea el lote, guarda el archivo y lo deja clasificado (RF-28, RF-34).
 *   ?auto_approve=1           además lo aprueba y aplica con IMPORT_MODE (atajo del bench)
 *   ?mode=<modo>              sobrescribe IMPORT_MODE para este lote (para comparar patrones sin redesplegar)
 *   ?crash_after_chunk=N      (solo con LAB_ALLOW_CRASH=1) mata el proceso a mitad del bloque N+1
 */
imports.post("/", requireUser, requireRole("admin", "catalogador"), async (c) => {
  const t0 = performance.now();
  const file = await receiveFile(c);
  if ("error" in file) return c.json({ error: file.error }, 400);
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!FORMATS[ext]) return c.json({ error: `formato no soportado: .${ext}. Use .xlsx o .xls` }, 415);
  if (file.size > config.import.maxUploadBytes) return c.json({ error: "archivo demasiado grande" }, 413);
  const bytes = file.bytes;
  const receiveMs = Math.round(performance.now() - t0);

  const { rows } = await q<{ id: string }>(
    pool,
    `insert into import_batch (filename, file_format, created_by, stats) values ($1, $2, $3, $4) returning id`,
    [file.name, ext, c.get("principal").userId, JSON.stringify({ upload_bytes: file.size, receive_ms: receiveMs, upload_via: file.via })],
  );
  const batchId = rows[0].id;
  await q(pool, `insert into import_file (batch_id, bytes) values ($1, $2)`, [batchId, bytes]);

  const stage = config.import.parseInWorker ? await runInThread("stage", batchId) : await stageBatch(pool, batchId);
  const classifyMs = await classifyBatch(pool, batchId);

  let apply: unknown = null;
  if (c.req.query("auto_approve") === "1") {
    const mode = (c.req.query("mode") as ImportMode) || config.import.mode;
    const crash = c.req.query("crash_after_chunk");
    await approveBatch(pool, batchId, c.get("principal").userId, mode, crash !== undefined ? Number(crash) : undefined);
    apply = await dispatchApply(pool, batchId, mode);
  }
  const batch = await getBatch(batchId);
  return c.json({ batch, stage, classify_ms: classifyMs, apply, total_request_ms: Math.round(performance.now() - t0) }, apply && (apply as { async: boolean }).async ? 202 : 200);
});

/** POST /imports/:id/approve — aplica con el modo configurado (RF-36, RN-08). */
imports.post("/:id/approve", requireUser, requireRole("admin"), async (c) => {
  const id = c.req.param("id");
  const mode = (c.req.query("mode") as ImportMode) || config.import.mode;
  const crash = c.req.query("crash_after_chunk");
  try {
    await approveBatch(pool, id, c.get("principal").userId, mode, crash !== undefined ? Number(crash) : undefined);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
  const t0 = performance.now();
  const out = await dispatchApply(pool, id, mode);
  await mergeStats(pool, id, { approve_request_ms: Math.round(performance.now() - t0) });
  return c.json({ batch: await getBatch(id), apply: out }, out.async ? 202 : 200);
});

/** POST /imports/:id/cancel — el catálogo no cambia (RF-36). */
imports.post("/:id/cancel", requireUser, requireRole("admin"), async (c) => {
  const { rowCount } = await q(pool, `update import_batch set status = 'cancelled' where id = $1 and status in ('uploaded', 'staged')`, [c.req.param("id")]);
  return rowCount ? c.json({ ok: true }) : c.json({ error: "solo se cancela un lote sin aplicar" }, 409);
});

/**
 * GET /imports/:id — estado del lote. Si el lote quedó a medias (lease vencido: la instancia murió),
 * lo retoma aquí con el mismo modo (RNF-19). En Render también lo hace el arranque (resumeStale);
 * en Vercel no hay arranque de larga vida, así que este es el camino. runBatch toma el lease: dos
 * consultas a la vez no aplican dos veces.
 */
imports.get("/:id", requireUser, async (c) => {
  const id = c.req.param("id");
  let b = await getBatch(id);
  if (!b) return c.json({ error: "no existe" }, 404);
  const stale = b.status === "applying" && (!b.lease_until || new Date(b.lease_until).getTime() < Date.now());
  if (config.import.resumeOnRead && stale && ["inline", "after_response", "worker_thread"].includes(b.mode)) {
    const t0 = performance.now();
    const out = await dispatchApply(pool, id, b.mode as ImportMode).catch((e: Error) => ({ async: false, error: e.message }));
    await mergeStats(pool, id, { resumed_on_read_ms: Math.round(performance.now() - t0) });
    b = { ...(await getBatch(id)), resumed_on_read: out };
  }
  return c.json(b);
});

async function getBatch(id: string) {
  const { rows } = await q(
    pool,
    `select id, filename, file_format, status, mode, total_rows, applied_rows, chunk_size, counts, stats, error,
            lease_owner, lease_until, created_at, approved_at, finished_at,
            (select count(*) from import_chunk where batch_id = b.id and status = 'done')::int as chunks_done,
            (select count(*) from import_chunk where batch_id = b.id)::int as chunks_total
       from import_batch b where id = $1`,
    [id],
  );
  return rows[0];
}

// Endpoint interno: lo llama Cloud Tasks (o el bench para forzar la reanudación).
// Si otro runner tiene el lease vigente responde 503 para que Cloud Tasks reintente con backoff.
export const internal = new Hono();
internal.post("/imports/:id/run", requireInternalToken, async (c) => {
  const t0 = performance.now();
  const r = await runBatch(pool, c.req.param("id"));
  if (r.status === "busy") return c.json(r, 503);
  return c.json({ ...r, request_ms: Math.round(performance.now() - t0) });
});
