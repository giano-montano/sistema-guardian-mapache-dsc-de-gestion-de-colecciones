// Endpoints del laboratorio, protegidos con LAB_ADMIN_TOKEN (cabecera x-lab-token).
// Sirven para sembrar y verificar sin depender de una UI, y para que el bench registre el estado
// real de la instancia y de la BD junto a cada medición.
import { Hono } from "hono";
import { auth, ROLES, type Role } from "../auth.js";
import { config, publicConfig } from "../config.js";
import { requireLabToken } from "../lib/authz.js";
import { pool, q, tx } from "../lib/db.js";
import { instance, mb, resetPeaks, totals } from "../lib/metrics.js";
import { verifyBatch } from "../import/pipeline.js";
import { DEFAULT_HIDDEN_FOR_CONSULTA } from "../import/mapping.js";

export const lab = new Hono();
lab.use("*", requireLabToken);

/** Estado de la BD: conteos, tamaño en disco por tabla (E7) y extensiones (filtro excluyente). */
lab.get("/info", async (c) => {
  const [counts, sizes, ext, meta, version] = await Promise.all([
    q(
      pool,
      `select (select count(*) from piece)::int as pieces, (select count(*) from piece where deleted_at is null)::int as active,
              (select count(*) from piece_identifier)::int as identifiers, (select count(*) from collection)::int as collections,
              (select count(*) from thesaurus_term)::int as terms, (select count(*) from audit_log)::int as audit_rows,
              (select count(*) from import_batch)::int as batches, (select count(*) from "user")::int as users,
              (select count(*) from media_object)::int as media`,
    ),
    q(
      pool,
      `select c.relname as table, pg_total_relation_size(c.oid)::bigint as total_bytes,
              pg_relation_size(c.oid)::bigint as heap_bytes, pg_indexes_size(c.oid)::bigint as index_bytes,
              coalesce(pg_total_relation_size(c.reltoastrelid), 0)::bigint as toast_bytes
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by 2 desc`,
    ),
    q(pool, `select extname, extversion from pg_extension order by 1`),
    q(pool, `select key, value from lab_meta`),
    q(pool, `select version() as v, pg_database_size(current_database())::bigint as db_bytes, current_setting('server_version_num') as num`),
  ]);
  return c.json({
    instance: { id: instance.id, seq: instance.seq, uptimeMs: Date.now() - instance.startedAt },
    config: publicConfig(),
    counts: counts.rows[0],
    db: { version: version.rows[0].v, dbBytes: Number(version.rows[0].db_bytes), dbMb: mb(Number(version.rows[0].db_bytes)) },
    tables: sizes.rows,
    extensions: ext.rows,
    meta: Object.fromEntries(meta.rows.map((r) => [r.key, r.value])),
  });
});

/** Contadores del proceso desde el arranque (o desde el último /lab/reset-peaks). */
lab.get("/stats", (c) =>
  c.json({
    instance: { id: instance.id, seq: instance.seq, uptimeMs: Date.now() - instance.startedAt },
    totals: { ...totals, rssPeakMb: mb(totals.rssPeak) },
    memory: Object.fromEntries(Object.entries(process.memoryUsage()).map(([k, v]) => [k, mb(v)])),
    cpu: process.cpuUsage(),
    pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
  }),
);
lab.post("/reset-peaks", (c) => {
  resetPeaks();
  return c.json({ ok: true });
});

lab.put("/meta/:key", async (c) => {
  await q(pool, `insert into lab_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()`, [
    c.req.param("key"),
    JSON.stringify(await c.req.json()),
  ]);
  return c.json({ ok: true });
});

/** POST /lab/thesaurus  [{label, parent}] — carga el tesauro jerárquico del manifiesto sintético. */
lab.post("/thesaurus", async (c) => {
  const terms = (await c.req.json()) as { label: string; parent: string | null }[];
  const n = await tx(pool, async (cl) => {
    const ids = new Map<string, number>();
    const { rows: existing } = await q<{ id: number; label: string }>(cl, `select id, label from thesaurus_term`);
    for (const r of existing) ids.set(r.label, r.id);
    let created = 0;
    // Los padres vienen antes que los hijos en el manifiesto.
    for (const t of terms) {
      if (ids.has(t.label)) continue;
      const parent = t.parent ? ids.get(t.parent) ?? null : null;
      const { rows } = await q<{ id: number }>(cl, `insert into thesaurus_term (parent_id, label) values ($1, $2) returning id`, [parent, t.label]);
      ids.set(t.label, rows[0].id);
      created++;
    }
    return created;
  });
  return c.json({ created: n });
});

/**
 * POST /lab/users {email, password, name, role, collections?: string[] | "all"}
 * Crea (o actualiza) un usuario con BetterAuth y le da permisos por colección (RNF-08).
 * Además siembra los campos ocultos por defecto para el rol consulta (RF-57).
 */
lab.post("/users", async (c) => {
  const b = (await c.req.json()) as { email: string; password: string; name?: string; role: Role; collections?: string[] | "all" };
  if (!ROLES.includes(b.role)) return c.json({ error: `rol inválido: ${b.role}` }, 400);
  let userId: string;
  const existing = await q<{ id: string }>(pool, `select id from "user" where email = $1`, [b.email.toLowerCase()]);
  if (existing.rows[0]) userId = existing.rows[0].id;
  else {
    const r = await auth.api.signUpEmail({ body: { email: b.email, password: b.password, name: b.name ?? b.email } });
    userId = r.user.id;
  }
  await q(pool, `update "user" set role = $2 where id = $1`, [userId, b.role]);
  await q(pool, `delete from user_collection_grant where user_id = $1`, [userId]);
  if (b.collections && b.collections !== "all") {
    await q(
      pool,
      `insert into user_collection_grant (user_id, collection_id) select $1, id from collection where name = any($2::text[]) on conflict do nothing`,
      [userId, b.collections],
    );
  } else if (b.collections === "all") {
    await q(pool, `insert into user_collection_grant (user_id, collection_id) select $1, id from collection on conflict do nothing`, [userId]);
  }
  await q(
    pool,
    `insert into role_hidden_field (role, field_key) select 'consulta', unnest($1::text[]) on conflict do nothing`,
    [DEFAULT_HIDDEN_FOR_CONSULTA],
  );
  return c.json({ userId, role: b.role });
});

/** GET /lab/imports/latest — estado del último lote (el bench lo sondea sin conocer aún su id). */
lab.get("/imports/latest", async (c) => {
  const { rows } = await q(
    pool,
    `select id, status, applied_rows, total_rows, created_at, stats from import_batch order by created_at desc limit 1`,
  );
  return c.json(rows[0] ?? null);
});

lab.get("/imports/:id/verify", async (c) => c.json(await verifyBatch(pool, c.req.param("id"))));

/**
 * POST /lab/imports/:id/rollback — deshace un lote de SOLO altas (herramienta del lab para repetir
 * mediciones de importación sobre la misma base de 20 000 piezas; en el producto no existe, RN-05).
 */
lab.post("/imports/:id/rollback", async (c) => {
  const id = c.req.param("id");
  const out = await tx(pool, async (cl) => {
    const { rows } = await q<{ n: number }>(
      cl,
      `select count(*)::int as n from import_staging where batch_id = $1 and classification = 'update'`,
      [id],
    );
    if (rows[0].n > 0) return { error: `el lote tiene ${rows[0].n} actualizaciones: no se puede deshacer` };
    const targets = `select target_piece_id from import_staging where batch_id = $1 and classification = 'new' and target_piece_id is not null`;
    await q(cl, `delete from audit_log where batch_id = $1`, [id]);
    await q(cl, `delete from media_object where piece_id in (${targets})`, [id]);
    await q(cl, `delete from piece_identifier where piece_id in (${targets})`, [id]);
    const { rows: emb } = await q<{ t: string | null }>(cl, `select to_regclass('public.piece_embedding')::text as t`);
    if (emb[0].t) await q(cl, `delete from piece_embedding where piece_id in (${targets})`, [id]);
    const del = await q(cl, `delete from piece where id in (${targets})`, [id]);
    await q(cl, `delete from import_chunk where batch_id = $1`, [id]);
    await q(cl, `delete from import_staging where batch_id = $1`, [id]);
    await q(cl, `delete from import_file where batch_id = $1`, [id]);
    await q(cl, `update import_batch set status = 'rolled_back' where id = $1`, [id]);
    return { deleted_pieces: del.rowCount };
  });
  return c.json(out, "error" in out ? 409 : 200);
});

/** POST /lab/staging/purge — borra staging y archivos de lotes ya aplicados (mide cuánto ocupa retenerlos, E7). */
lab.post("/staging/purge", async (c) => {
  const a = await q(pool, `delete from import_staging s using import_batch b where b.id = s.batch_id and b.status in ('applied', 'cancelled')`);
  const b = await q(pool, `delete from import_file f using import_batch b where b.id = f.batch_id and b.status in ('applied', 'cancelled')`);
  return c.json({ staging_rows: a.rowCount, files: b.rowCount });
});

/** POST /lab/pieces/:id/move {collection} y /lab/pieces/:id/delete — casos de E3-B (pieza que cambia o se da de baja). */
lab.post("/pieces/:id/move", async (c) => {
  const { collection } = (await c.req.json()) as { collection: string };
  const { rowCount } = await q(pool, `update piece set collection_id = (select id from collection where name = $2), updated_at = now() where id = $1`, [
    Number(c.req.param("id")),
    collection,
  ]);
  return c.json({ ok: rowCount === 1 });
});
lab.post("/pieces/:id/delete", async (c) => {
  const { rowCount } = await q(pool, `update piece set deleted_at = now() where id = $1`, [Number(c.req.param("id"))]);
  return c.json({ ok: rowCount === 1 });
});
lab.post("/pieces/:id/restore", async (c) => {
  const { rowCount } = await q(pool, `update piece set deleted_at = null where id = $1`, [Number(c.req.param("id"))]);
  return c.json({ ok: rowCount === 1 });
});

/** POST /lab/reset — vacía el catálogo y las colecciones (solo con LAB_ALLOW_RESET=1). No toca usuarios ni tesauro. */
lab.post("/reset", async (c) => {
  if (!config.labAllowReset) return c.json({ error: "LAB_ALLOW_RESET=0" }, 403);
  await q(
    pool,
    `truncate audit_log, media_object, piece_identifier, import_chunk, import_staging, import_file, import_batch, piece,
              user_collection_grant, collection restart identity cascade`,
  );
  return c.json({ ok: true });
});
