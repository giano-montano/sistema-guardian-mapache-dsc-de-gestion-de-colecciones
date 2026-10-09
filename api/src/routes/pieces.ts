// Consulta (RF-41..44) con autorización y visibilidad en el servidor (RNF-08, RF-57).
import { Hono } from "hono";
import { grantFilter, principal, redact, requireUser } from "../lib/authz.js";
import { pool, q } from "../lib/db.js";
import { normalizeCode, normalizeLabel } from "../lib/normalize.js";

export const pieces = new Hono();
pieces.use("*", requireUser);

const PIECE_COLS = `p.id, p.title, p.description, p.fields, p.collection_id, c.name as collection,
  (select json_agg(json_build_object('type', i.type, 'value', i.value_original) order by i.type)
     from piece_identifier i where i.piece_id = p.id) as identifiers`;

/** GET /pieces/by-code/:code — búsqueda por código exacto en formato original o equivalente (RNF-04, RF-41). */
pieces.get("/by-code/:code", async (c) => {
  const p = principal(c);
  const norm = normalizeCode(c.req.param("code"));
  const [cond, params] = grantFilter(p, "p", 2);
  const { rows } = await q(
    pool,
    `select ${PIECE_COLS}
       from piece_identifier pi
       join piece p on p.id = pi.piece_id and p.deleted_at is null
       left join collection c on c.id = p.collection_id
      where pi.value_normalized = $1 and ${cond}
      limit 20`,
    [norm, ...params],
    `by_code_${p.grants === "all" ? "all" : "grants"}`,
  );
  return c.json({ normalized: norm, count: rows.length, items: rows.map((r) => redact(p, r)) });
});

/**
 * GET /pieces?collection=&term=&q=&code=&page=&size= — listado paginado con filtros combinados (RF-42, RF-43).
 * term incluye los términos específicos del tesauro (CTE recursiva).
 */
pieces.get("/", async (c) => {
  const p = principal(c);
  const size = Math.min(100, Math.max(1, Number(c.req.query("size") ?? 25)));
  const page = Math.max(1, Number(c.req.query("page") ?? 1));
  const where: string[] = ["p.deleted_at is null"];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replaceAll("$?", `$${params.length}`));
  };
  if (p.grants !== "all") add("p.collection_id = any($?::bigint[])", p.grants);
  const collection = c.req.query("collection");
  if (collection) add("p.collection_id = $?::bigint", Number(collection));
  const term = c.req.query("term");
  let cte = "";
  if (term) {
    params.push(normalizeLabel(term));
    cte = `with recursive t as (
             select id from thesaurus_term where label_norm = $${params.length}
             union all
             select tt.id from thesaurus_term tt join t on tt.parent_id = t.id)`;
    where.push("p.term_id in (select id from t)");
  }
  const text = c.req.query("q");
  if (text) add("p.search_tsv @@ websearch_to_tsquery('spanish', lab_unaccent($?))", text);
  const code = c.req.query("code");
  if (code) add("exists (select 1 from piece_identifier i where i.piece_id = p.id and i.value_normalized like $? || '%')", normalizeCode(code));

  params.push(size, (page - 1) * size);
  const sql = `${cte}
    select ${PIECE_COLS}, count(*) over () as total
      from piece p left join collection c on c.id = p.collection_id
     where ${where.join(" and ")}
     order by p.id
     limit $${params.length - 1} offset $${params.length}`;
  const { rows } = await q(pool, sql, params);
  const total = Number(rows[0]?.total ?? 0);
  return c.json({ page, size, total, items: rows.map(({ total: _t, ...r }) => redact(p, r)) });
});

/** GET /pieces/:id — ficha completa con datos de origen, respetando campos ocultos (RF-44). */
pieces.get("/:id{[0-9]+}", async (c) => {
  const p = principal(c);
  const [cond, params] = grantFilter(p, "p", 2);
  const { rows } = await q(
    pool,
    `select ${PIECE_COLS}, p.source_data, p.created_at, p.updated_at,
            (select json_agg(json_build_object('id', m.id, 'kind', m.kind, 'key', m.r2_key)) from media_object m where m.piece_id = p.id) as media
       from piece p left join collection c on c.id = p.collection_id
      where p.id = $1 and p.deleted_at is null and ${cond}`,
    [Number(c.req.param("id")), ...params],
  );
  return rows[0] ? c.json(redact(p, rows[0])) : c.json({ error: "no existe o sin permiso" }, 404);
});
