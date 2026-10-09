// Índice vectorial (E3). Variante A: pgvector en la misma BD (el filtro de autorización va en el SQL).
// Variante B: servicio aparte que devuelve SOLO ids; la API vuelve a aplicar autorización y bajas
// en Postgres, y el índice se regenera desde Postgres (fuente de verdad).
import { config } from "../config.js";
import { pool, q } from "../lib/db.js";

export interface VectorHit {
  id: number;
  score: number;
}
export interface ExternalIndex {
  id: string;
  upsert(items: { id: number; vector: number[]; collection: number | null }[]): Promise<void>;
  query(vector: number[], k: number): Promise<VectorHit[]>;
  remove(ids: number[]): Promise<void>;
}

const v = config.vector;
async function call(url: string, init: RequestInit) {
  const r = await fetch(url, init);
  const text = await r.text();
  if (!r.ok) throw new Error(`${url} → ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
const json = (method: string, headers: Record<string, string>, body?: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json", ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

// Upstash Vector (REST). https://upstash.com/docs/vector
const upstash = (): ExternalIndex => {
  const h = { authorization: `Bearer ${v.apiKey}` };
  return {
    id: "upstash",
    async upsert(items) {
      await call(`${v.url}/upsert`, json("POST", h, items.map((i) => ({ id: String(i.id), vector: i.vector, metadata: { col: i.collection } }))));
    },
    async query(vector, k) {
      const out = await call(`${v.url}/query`, json("POST", h, { vector, topK: k, includeMetadata: false }));
      return (out.result as { id: string; score: number }[]).map((x) => ({ id: Number(x.id), score: x.score }));
    },
    async remove(ids) {
      await call(`${v.url}/delete`, json("DELETE", h, ids.map(String)));
    },
  };
};

// Pinecone (data plane REST). VECTOR_SERVICE_URL = host del índice (https://<index>-<proj>.svc.<region>.pinecone.io)
const pinecone = (): ExternalIndex => {
  const h = { "Api-Key": v.apiKey, "X-Pinecone-API-Version": process.env.PINECONE_API_VERSION || "2025-04" };
  return {
    id: "pinecone",
    async upsert(items) {
      await call(`${v.url}/vectors/upsert`, json("POST", h, { vectors: items.map((i) => ({ id: String(i.id), values: i.vector, metadata: { col: i.collection ?? 0 } })) }));
    },
    async query(vector, k) {
      const out = await call(`${v.url}/query`, json("POST", h, { vector, topK: k, includeMetadata: false, includeValues: false }));
      return (out.matches as { id: string; score: number }[]).map((x) => ({ id: Number(x.id), score: x.score }));
    },
    async remove(ids) {
      await call(`${v.url}/vectors/delete`, json("POST", h, { ids: ids.map(String) }));
    },
  };
};

// Qdrant Cloud (REST). VECTOR_SERVICE_INDEX = colección.
const qdrant = (): ExternalIndex => {
  const h = { "api-key": v.apiKey };
  return {
    id: "qdrant",
    async upsert(items) {
      await call(`${v.url}/collections/${v.index}/points?wait=true`, json("PUT", h, { points: items.map((i) => ({ id: i.id, vector: i.vector, payload: { col: i.collection } })) }));
    },
    async query(vector, k) {
      const out = await call(`${v.url}/collections/${v.index}/points/query`, json("POST", h, { query: vector, limit: k, with_payload: false }));
      return (out.result.points as { id: number; score: number }[]).map((x) => ({ id: Number(x.id), score: x.score }));
    },
    async remove(ids) {
      await call(`${v.url}/collections/${v.index}/points/delete?wait=true`, json("POST", h, { points: ids }));
    },
  };
};

// Cloudflare Vectorize vía REST. Free: 5 M de dimensiones almacenadas → con 20 000 piezas exige ≤ 250 dims.
const vectorize = (): ExternalIndex => {
  const base = `https://api.cloudflare.com/client/v4/accounts/${config.embeddings.accountId}/vectorize/v2/indexes/${v.index}`;
  const h = { authorization: `Bearer ${v.apiKey || config.embeddings.cfToken}` };
  return {
    id: "vectorize",
    async upsert(items) {
      const ndjson = items.map((i) => JSON.stringify({ id: String(i.id), values: i.vector, metadata: { col: i.collection ?? 0 } })).join("\n");
      await call(`${base}/upsert`, { method: "POST", headers: { ...h, "content-type": "application/x-ndjson" }, body: ndjson });
    },
    async query(vector, k) {
      const out = await call(`${base}/query`, json("POST", h, { vector, topK: k, returnMetadata: "none" }));
      return (out.result.matches as { id: string; score: number }[]).map((x) => ({ id: Number(x.id), score: x.score }));
    },
    async remove(ids) {
      await call(`${base}/delete_by_ids`, json("POST", h, { ids: ids.map(String) }));
    },
  };
};

const SERVICES: Record<string, () => ExternalIndex> = { upstash, pinecone, qdrant, vectorize };
export function externalIndex(): ExternalIndex {
  const make = SERVICES[v.service];
  if (!make) throw new Error(`VECTOR_SERVICE=${v.service} no es un servicio externo (${Object.keys(SERVICES).join(", ")})`);
  return make();
}

/** Crea la tabla de vectores con la dimensión del proveedor elegido (idempotente). */
export async function ensurePgvector(dim: number) {
  await q(pool, `create extension if not exists vector`);
  await q(
    pool,
    `create table if not exists piece_embedding (
       piece_id bigint primary key references piece(id),
       model text not null,
       embedding vector(${Number(dim)}) not null,
       text_hash text not null,
       updated_at timestamptz not null default now())`,
  );
  await q(pool, `create index if not exists piece_embedding_hnsw on piece_embedding using hnsw (embedding vector_cosine_ops)`);
}
