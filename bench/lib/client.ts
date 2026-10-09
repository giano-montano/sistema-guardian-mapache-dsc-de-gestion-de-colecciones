// Cliente de la API del lab: sesión de BetterAuth por cookie, llamadas de lab con token y subida multipart.
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { json, request, type ReqOpts, type Timing } from "./http.ts";
import { need } from "./env.ts";

export class Api {
  cookie = "";
  constructor(readonly base: string) {}

  private h(extra: Record<string, string> = {}) {
    return { origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}), ...extra };
  }
  get(p: string, o: ReqOpts = {}) {
    return request(this.base + p, { ...o, headers: this.h(o.headers) });
  }
  post(p: string, body?: unknown, o: ReqOpts = {}) {
    return request(this.base + p, {
      ...o,
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: this.h({ "content-type": "application/json", ...o.headers }),
    });
  }
  lab(method: string, p: string, body?: unknown) {
    return request(this.base + "/lab" + p, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "content-type": "application/json", "x-lab-token": need("LAB_ADMIN_TOKEN") },
    });
  }

  /** Inicia sesión y guarda la cookie. Devuelve el Timing del login (CPU del hash en Server-Timing). */
  static rateLimited = 0;
  async login(email: string, password: string): Promise<Timing> {
    // BetterAuth limita /sign-in a 3 intentos por 10 s por IP (regla por defecto en producción).
    // Todo el bench sale de una IP, como el museo detrás de su NAT: se respeta X-Retry-After.
    let t = await this.post("/api/auth/sign-in/email", { email, password });
    for (let i = 0; t.status === 429 && i < 20; i++) {
      Api.rateLimited++;
      const wait = Number(t.headers["x-retry-after"] ?? t.headers["retry-after"] ?? 5);
      await new Promise((r) => setTimeout(r, (wait + 0.2) * 1000));
      t = await this.post("/api/auth/sign-in/email", { email, password });
    }
    if (!t.ok) throw new Error(`login ${email}: ${t.status} ${t.body.toString().slice(0, 200)}`);
    const set = t.headers["set-cookie"] ?? [];
    this.cookie = set.map((c) => c.split(";")[0]).join("; ");
    return t;
  }

  /**
   * Sube el Excel. Si la API tiene S3 (B2): pide una URL prefirmada, sube directo y manda la clave
   * (obligatorio en Vercel por el límite de 4,5 MB; se usa igual en Render para medir lo mismo).
   * Sin S3 (local), multipart. `Api.lastUpload` guarda los tiempos de cada paso.
   */
  static lastUpload: { via: string; signMs?: number; putMs?: number } = { via: "" };
  async upload(p: string, file: string, query = ""): Promise<Timing> {
    const bytes = fs.readFileSync(file);
    const sig = await this.post(`${p}/upload-url`, { filename: path.basename(file), bytes: bytes.length });
    if (sig.status !== 501) {
      if (!sig.ok) throw new Error(`upload-url: ${sig.status} ${sig.body.toString().slice(0, 200)}`);
      const s = json<{ key: string; url: string; headers: Record<string, string> }>(sig);
      const put = await request(s.url, { method: "PUT", body: bytes, headers: s.headers, timeoutMs: 600_000 });
      if (!put.ok) throw new Error(`PUT a B2: ${put.status} ${put.body.toString().slice(0, 200)}`);
      Api.lastUpload = { via: "s3", signMs: sig.totalMs, putMs: put.totalMs };
      return this.post(p + query, { key: s.key, filename: path.basename(file) }, { timeoutMs: 1_800_000 });
    }
    Api.lastUpload = { via: "multipart" };
    return this.multipart(p, file, query);
  }

  async multipart(p: string, file: string, query = ""): Promise<Timing> {
    const boundary = `----lab${randomUUID()}`;
    const name = path.basename(file);
    const head = Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: application/octet-stream\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([head, fs.readFileSync(file), tail]);
    return request(this.base + p + query, {
      method: "POST",
      body,
      headers: this.h({ "content-type": `multipart/form-data; boundary=${boundary}` }),
      timeoutMs: 1_800_000,
    });
  }
}

export { json };
