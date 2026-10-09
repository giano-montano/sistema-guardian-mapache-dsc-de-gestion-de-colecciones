// Instrumentación del proceso y de cada request.
//
// - Cada request lleva un contexto (AsyncLocalStorage) donde se acumulan los tiempos por segmento
//   (auth, db, emb, vec...) y los bytes leídos/escritos en el socket de Postgres.
// - La respuesta lleva Server-Timing con esos segmentos, y X-Instance-* para que el bench distinga
//   un arranque en frío (seq=1) sin adivinar por la latencia.
// - Un muestreador de RSS cada 50 ms guarda el pico (process.memoryUsage().rss).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export interface ReqCtx {
  segments: Map<string, { ms: number; n: number }>;
  dbRx: number;
  dbTx: number;
  dbQueries: number;
}
export const als = new AsyncLocalStorage<ReqCtx>();

export const instance = {
  id: randomUUID().slice(0, 8),
  startedAt: Date.now(),
  bootMs: Math.round(performance.now()),
  seq: 0,
};

export const totals = {
  requests: 0,
  httpBytesOut: 0,
  dbRx: 0,
  dbTx: 0,
  dbQueries: 0,
  rssPeak: 0,
  rssPeakSince: Date.now(),
};

const sampler = setInterval(() => {
  const rss = process.memoryUsage.rss();
  if (rss > totals.rssPeak) totals.rssPeak = rss;
}, 50);
sampler.unref();

export function resetPeaks() {
  totals.rssPeak = process.memoryUsage.rss();
  totals.rssPeakSince = Date.now();
}

export function addSegment(name: string, ms: number) {
  const ctx = als.getStore();
  if (!ctx) return;
  const s = ctx.segments.get(name) ?? { ms: 0, n: 0 };
  s.ms += ms;
  s.n += 1;
  ctx.segments.set(name, s);
}

export async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    addSegment(name, performance.now() - t0);
  }
}

// Mide un tramo síncrono o asíncrono y además el pico de RSS mientras dura (para importación y exportación).
export async function withPeak<T>(fn: () => Promise<T>): Promise<{ result: T; rssPeakMb: number; cpuMs: number; ms: number }> {
  let peak = process.memoryUsage.rss();
  const t = setInterval(() => {
    const r = process.memoryUsage.rss();
    if (r > peak) peak = r;
  }, 25);
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  try {
    const result = await fn();
    const cpu = process.cpuUsage(cpu0);
    return { result, rssPeakMb: mb(peak), cpuMs: Math.round((cpu.user + cpu.system) / 1000), ms: Math.round(performance.now() - t0) };
  } finally {
    clearInterval(t);
  }
}

export const mb = (b: number) => Math.round((b / 1024 / 1024) * 10) / 10;

export const requestMetrics: MiddlewareHandler = async (c, next) => {
  const ctx: ReqCtx = { segments: new Map(), dbRx: 0, dbTx: 0, dbQueries: 0 };
  instance.seq += 1;
  totals.requests += 1;
  const seq = instance.seq;
  const t0 = performance.now();
  const cpu0 = process.cpuUsage();
  await als.run(ctx, () => next());
  const total = performance.now() - t0;
  const cpu = process.cpuUsage(cpu0);
  const parts = [`app;dur=${total.toFixed(1)}`];
  for (const [k, v] of ctx.segments) parts.push(`${k};dur=${v.ms.toFixed(1)};desc="n=${v.n}"`);
  // CPU del proceso durante el request. Con requests concurrentes incluye CPU ajena: se reporta como aproximación.
  parts.push(`cpu;dur=${((cpu.user + cpu.system) / 1000).toFixed(1)}`);
  if (ctx.dbQueries) parts.push(`dbq;desc="${ctx.dbQueries}"`, `dbrx;desc="${ctx.dbRx}"`, `dbtx;desc="${ctx.dbTx}"`);
  c.header("Server-Timing", parts.join(", "));
  c.header("X-Instance-Id", instance.id);
  c.header("X-Instance-Seq", String(seq));
  c.header("X-Instance-Uptime-Ms", String(Date.now() - instance.startedAt));
  c.header("X-Runtime", process.env.RUNTIME_NAME || "local");
  const len = Number(c.res.headers.get("content-length") ?? 0);
  if (len) totals.httpBytesOut += len;
};
