// Proveedores de embeddings (E3, D-02). La API solo llama a un servicio externo (decisión cerrada:
// nunca un modelo dentro de la API). "fake" es determinista y local: sirve para probar el flujo y la
// latencia de la BD sin gastar cuota ni enviar datos a nadie.
import { createHash } from "node:crypto";
import { config } from "../config.js";

export interface Embedder {
  id: string;
  dim: number;
  embed(texts: string[], kind: "document" | "query"): Promise<number[][]>;
}

const env = config.embeddings;

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${url.split("?")[0]} → ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// Cloudflare Workers AI (REST). bge-m3: multilingüe, 1024 dimensiones.
// https://developers.cloudflare.com/workers-ai/models/bge-m3/
const cloudflare = (): Embedder => {
  const model = env.model || "@cf/baai/bge-m3";
  return {
    id: `cloudflare:${model}`,
    dim: env.dim || 1024,
    async embed(texts) {
      const out = await post(`https://api.cloudflare.com/client/v4/accounts/${env.accountId}/ai/run/${model}`, { authorization: `Bearer ${env.cfToken}` }, { text: texts });
      const data = out.result?.data ?? out.result?.response;
      if (!Array.isArray(data)) throw new Error(`respuesta inesperada de Workers AI: ${JSON.stringify(out).slice(0, 200)}`);
      return data;
    },
  };
};

// Google Gemini API. gemini-embedding-2 no usa task_type: se antepone el prefijo de tarea al texto.
// Ojo RNF-18: en la capa gratuita Google declara que usa los datos para mejorar sus productos.
// https://ai.google.dev/gemini-api/docs/embeddings
const gemini = (): Embedder => {
  const model = env.model || "gemini-embedding-2";
  const dim = env.dim || 768;
  return {
    id: `gemini:${model}`,
    dim,
    async embed(texts, kind) {
      const out = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`,
        { "x-goog-api-key": env.apiKey },
        {
          requests: texts.map((t) => ({
            model: `models/${model}`,
            content: { parts: [{ text: kind === "query" ? `task: search result | query: ${t}` : `title: none | text: ${t}` }] },
            output_dimensionality: dim,
          })),
        },
      );
      return (out.embeddings as { values: number[] }[]).map((e) => e.values);
    },
  };
};

// Jina AI (API compatible con OpenAI). jina-embeddings-v3 admite "task" y dimensiones Matryoshka.
const jina = (): Embedder => {
  const model = env.model || "jina-embeddings-v3";
  const dim = env.dim || 1024;
  return {
    id: `jina:${model}`,
    dim,
    async embed(texts, kind) {
      const out = await post(
        "https://api.jina.ai/v1/embeddings",
        { authorization: `Bearer ${env.apiKey}` },
        { model, input: texts, dimensions: dim, task: kind === "query" ? "retrieval.query" : "retrieval.passage" },
      );
      return (out.data as { embedding: number[] }[]).map((d) => d.embedding);
    },
  };
};

// Determinista y local: bolsa de palabras con hashing, normalizada. Sin red.
const fake = (): Embedder => {
  const dim = env.dim || 256;
  return {
    id: `fake:${dim}`,
    dim,
    async embed(texts) {
      return texts.map((t) => {
        const v = new Array(dim).fill(0);
        for (const w of t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\W+/).filter(Boolean)) {
          const h = createHash("md5").update(w).digest();
          v[h.readUInt32LE(0) % dim] += h[4] & 1 ? 1 : -1;
        }
        const n = Math.hypot(...v) || 1;
        return v.map((x) => x / n);
      });
    },
  };
};

const PROVIDERS: Record<string, () => Embedder> = { cloudflare, gemini, jina, fake };

let cached: Embedder | undefined;
export function embedder(): Embedder {
  if (cached) return cached;
  const make = PROVIDERS[env.provider];
  if (!make) throw new Error(`EMBEDDINGS_PROVIDER inválido o vacío (${env.provider}). Opciones: ${Object.keys(PROVIDERS).join(", ")}`);
  cached = make();
  return cached;
}
