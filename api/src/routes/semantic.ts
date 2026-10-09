// Búsqueda semántica (E3). El embedding de la consulta se calcula en runtime (su latencia suma).
// La autorización (colecciones) y las bajas se aplican SIEMPRE en Postgres (RNF-08, RF-57):
//   variant=pgvector  filtro en el mismo SQL; con iter=1 activa hnsw.iterative_scan (pgvector ≥ 0.8)
//                     para que el filtro no deje menos de k resultados.
//   variant=external  el servicio devuelve ids (sobre-pide ×overfetch); la API descarta los no
//                     permitidos o dados de baja y reporta cuántos descartó.
import { Hono } from "hono";
import { embedder } from "../embeddings/index.js";
import { externalIndex } from "../vector/index.js";
import { principal, requireUser } from "../lib/authz.js";
import { pool, q, tx } from "../lib/db.js";
import { timed } from "../lib/metrics.js";

export const semantic = new Hono();
semantic.use("*", requireUser);

semantic.get("/", async (c) => {
  const p = principal(c);
  const text = c.req.query("q");
  if (!text) return c.json({ error: "falta q" }, 400);
  const k = Math.min(50, Number(c.req.query("k") ?? 10));
  const variant = c.req.query("variant") ?? "pgvector";
  const [vec] = await timed("emb", () => embedder().embed([text], "query"));
  const literal = `[${vec.join(",")}]`;
  const grants = p.grants === "all" ? null : p.grants;

  if (variant === "pgvector") {
    const iter = c.req.query("iter") === "1";
    const rows = await tx(pool, async (cl) => {
      if (iter) await q(cl, `set local hnsw.iterative_scan = relaxed_order`);
      const r = await timed("vec", () =>
        q(
          cl,
          `select p.id, p.title, p.collection_id, 1 - (e.embedding <=> $1::vector) as score
             from piece_embedding e join piece p on p.id = e.piece_id
            where p.deleted_at is null and ($2::bigint[] is null or p.collection_id = any($2::bigint[]))
            order by e.embedding <=> $1::vector limit $3`,
          [literal, grants, k],
        ),
      );
      return r.rows;
    });
    return c.json({ variant, k, returned: rows.length, items: rows });
  }

  const overfetch = Number(c.req.query("overfetch") ?? 3);
  const hits = await timed("vec", () => externalIndex().query(vec, k * overfetch));
  const ids = hits.map((h) => h.id);
  const { rows } = await q<{ id: number; title: string; collection_id: number }>(
    pool,
    `select p.id, p.title, p.collection_id from piece p
      where p.id = any($1::bigint[]) and p.deleted_at is null and ($2::bigint[] is null or p.collection_id = any($2::bigint[]))`,
    [ids, grants],
  );
  const allowed = new Map(rows.map((r) => [Number(r.id), r]));
  const items = hits
    .filter((h) => allowed.has(h.id))
    .slice(0, k)
    .map((h) => ({ ...allowed.get(h.id)!, score: h.score }));
  return c.json({ variant, k, overfetch, fetched: hits.length, dropped: hits.length - allowed.size, returned: items.length, items });
});
