// Construye (o actualiza) los embeddings de todas las piezas desde Postgres (fuente de verdad).
// Solo usa campos descriptivos visibles (EMBED_FIELDS); nunca los ocultos, donantes ni valorización.
//
// Uso (con .env cargado): npm run embed-build -w api -- --target pgvector|external|both [--batch 50] [--limit N]
// Escribe una línea JSON por lote con la latencia del proveedor: insumo de la tabla de E3.
import { createHash } from "node:crypto";
import { pool, q } from "../lib/db.js";
import { embedder } from "../embeddings/index.js";
import { ensurePgvector, externalIndex } from "../vector/index.js";
import { EMBED_FIELDS } from "../import/mapping.js";

const args = process.argv.slice(2);
const opt = (n: string, d?: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const target = opt("--target", "pgvector")!;
const batch = Number(opt("--batch", "50"));
const limit = Number(opt("--limit", "0"));

export function embedText(fields: Record<string, unknown>, collection: string | null) {
  const parts = EMBED_FIELDS.map((k) => fields[k]).filter((x) => x !== null && x !== undefined && String(x).trim() !== "");
  if (collection) parts.push(collection);
  return parts.map(String).join(". ").replace(/\s+/g, " ").slice(0, 2000);
}

const e = embedder();
if (target !== "external") await ensurePgvector(e.dim);
const ext = target !== "pgvector" ? externalIndex() : undefined;

let after = 0;
let done = 0;
let tokensApprox = 0;
const t0 = performance.now();
for (;;) {
  const { rows } = await q<{ id: number; fields: Record<string, unknown>; collection: string | null; collection_id: number | null; text_hash: string | null }>(
    pool,
    `select p.id, p.fields, c.name as collection, p.collection_id,
            ${target !== "external" ? "(select text_hash from piece_embedding pe where pe.piece_id = p.id)" : "null"} as text_hash
       from piece p left join collection c on c.id = p.collection_id
      where p.id > $1 and p.deleted_at is null order by p.id limit $2`,
    [after, batch],
  );
  if (!rows.length) break;
  after = rows[rows.length - 1].id;
  const todo = rows
    .map((r) => {
      const text = embedText(r.fields, r.collection);
      return { ...r, text, hash: createHash("sha1").update(`${e.id}|${text}`).digest("hex") };
    })
    .filter((r) => r.text && r.hash !== r.text_hash);
  if (!todo.length) continue;
  const tb = performance.now();
  const vectors = await e.embed(todo.map((r) => r.text), "document");
  const embMs = performance.now() - tb;
  tokensApprox += todo.reduce((s, r) => s + Math.ceil(r.text.length / 4), 0);
  if (target !== "external") {
    await q(
      pool,
      `insert into piece_embedding (piece_id, model, embedding, text_hash)
       select x.id, $1, x.v::vector, x.h from jsonb_to_recordset($2::jsonb) as x(id bigint, v text, h text)
       on conflict (piece_id) do update set embedding = excluded.embedding, model = excluded.model, text_hash = excluded.text_hash, updated_at = now()`,
      [e.id, JSON.stringify(todo.map((r, i) => ({ id: r.id, v: `[${vectors[i].join(",")}]`, h: r.hash })))],
    );
  }
  if (ext) await ext.upsert(todo.map((r, i) => ({ id: r.id, vector: vectors[i], collection: r.collection_id })));
  done += todo.length;
  console.log(JSON.stringify({ batch: todo.length, done, emb_ms: Math.round(embMs), per_item_ms: Math.round(embMs / todo.length) }));
  if (limit && done >= limit) break;
}
console.log(
  JSON.stringify({ summary: true, provider: e.id, dim: e.dim, target, embedded: done, tokens_approx: tokensApprox, total_s: Math.round((performance.now() - t0) / 1000) }),
);
await pool.end();
