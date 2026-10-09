// Cliente HTTP con desglose de tiempos (DNS, TCP, TLS, TTFB, total) y lectura de Server-Timing.
// Separar red de servidor es lo que permite decir "el frío es del runtime" o "es de la BD".
import * as http from "node:http";
import * as https from "node:https";
import * as zlib from "node:zlib";

export interface Timing {
  url: string;
  status: number;
  ok: boolean;
  reused: boolean;
  dnsMs: number;
  tcpMs: number;
  tlsMs: number;
  ttfbMs: number;
  totalMs: number;
  wireBytes: number;
  bodyBytes: number;
  encoding: string;
  headers: http.IncomingHttpHeaders;
  server: Record<string, { dur?: number; desc?: string }>;
  body: Buffer;
  error?: string;
}

export interface ReqOpts {
  method?: string;
  headers?: Record<string, string>;
  body?: Buffer | string;
  /** "fresh" abre conexión nueva (mide DNS+TCP+TLS); por defecto keep-alive. */
  agent?: "fresh" | http.Agent;
  timeoutMs?: number;
  gzip?: boolean;
}

const keepAlive = {
  http: new http.Agent({ keepAlive: true, maxSockets: 64 }),
  https: new https.Agent({ keepAlive: true, maxSockets: 64 }),
};

export function parseServerTiming(h?: string | string[]): Timing["server"] {
  const out: Timing["server"] = {};
  const s = Array.isArray(h) ? h.join(",") : h;
  if (!s) return out;
  for (const part of s.split(",")) {
    const [name, ...params] = part.trim().split(";");
    const e: { dur?: number; desc?: string } = {};
    for (const p of params) {
      const [k, v] = p.trim().split("=");
      if (k === "dur") e.dur = Number(v);
      if (k === "desc") e.desc = v?.replace(/^"|"$/g, "");
    }
    out[name.trim()] = e;
  }
  return out;
}

export function request(url: string, o: ReqOpts = {}): Promise<Timing> {
  const u = new URL(url);
  const isHttps = u.protocol === "https:";
  const mod = isHttps ? https : http;
  const agent = o.agent === "fresh" ? new mod.Agent({ keepAlive: false }) : (o.agent ?? (isHttps ? keepAlive.https : keepAlive.http));
  const t0 = performance.now();
  let tLookup = NaN;
  let tConnect = NaN;
  let tSecure = NaN;
  let tFirst = NaN;
  let reused = true;
  return new Promise((resolve) => {
    const headers: Record<string, string> = { "accept-encoding": o.gzip === false ? "identity" : "gzip", ...o.headers };
    if (o.body !== undefined) headers["content-length"] = String(Buffer.byteLength(o.body));
    const req = mod.request(u, { method: o.method ?? "GET", headers, agent, timeout: o.timeoutMs ?? 120_000 }, (res) => {
      tFirst = performance.now();
      const chunks: Buffer[] = [];
      let wire = 0;
      res.on("data", (c: Buffer) => {
        wire += c.length;
        chunks.push(c);
      });
      res.on("end", () => {
        const tEnd = performance.now();
        const raw = Buffer.concat(chunks);
        const enc = String(res.headers["content-encoding"] ?? "identity");
        let body = raw;
        try {
          if (enc === "gzip") body = zlib.gunzipSync(raw);
          else if (enc === "deflate") body = zlib.inflateSync(raw);
          else if (enc === "br") body = zlib.brotliDecompressSync(raw);
        } catch {
          /* cuerpo truncado: se deja crudo */
        }
        resolve({
          url,
          status: res.statusCode ?? 0,
          ok: (res.statusCode ?? 0) < 400,
          reused,
          dnsMs: reused ? 0 : tLookup - t0,
          tcpMs: reused ? 0 : tConnect - (Number.isFinite(tLookup) ? tLookup : t0),
          tlsMs: reused || !isHttps ? 0 : tSecure - tConnect,
          ttfbMs: tFirst - t0,
          totalMs: tEnd - t0,
          wireBytes: wire,
          bodyBytes: body.length,
          encoding: enc,
          headers: res.headers,
          server: parseServerTiming(res.headers["server-timing"]),
          body,
        });
        if (o.agent === "fresh") (agent as http.Agent).destroy();
      });
    });
    req.on("socket", (s) => {
      // Un socket nuevo emite lookup/connect; uno reutilizado no (y no se le agregan listeners).
      if (!(s as unknown as { connecting?: boolean }).connecting) return;
      reused = false;
      s.once("lookup", () => (tLookup = performance.now()));
      s.once("connect", () => (tConnect = performance.now()));
      s.once("secureConnect", () => (tSecure = performance.now()));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) =>
      resolve({
        url,
        status: 0,
        ok: false,
        reused,
        dnsMs: NaN,
        tcpMs: NaN,
        tlsMs: NaN,
        ttfbMs: NaN,
        totalMs: performance.now() - t0,
        wireBytes: 0,
        bodyBytes: 0,
        encoding: "",
        headers: {},
        server: {},
        body: Buffer.alloc(0),
        error: e.message,
      }),
    );
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}

export const json = <T = unknown>(t: Timing): T => JSON.parse(t.body.toString("utf8") || "null") as T;
