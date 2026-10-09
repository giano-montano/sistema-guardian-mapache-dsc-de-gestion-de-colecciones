// E4 (Worker de medios, D2) y E9 (subida de fotos).
//
//   npx tsx bench/media.ts --target vercel --photos data/private/photos --n 50
//   npx tsx bench/media.ts --target render --synthetic 5 --thumb   (PNG de ruido, sin fotos reales)
//
// 1. Subida por URL prefirmada (PUT directo a B2) y por el Worker (PUT con token de escritura).
//    Con --thumb, además sube una "miniatura" de ~25 KB por URL prefirmada (thumb_of): en el producto la
//    genera el navegador, porque Cloudflare Images pide suscripción. Se mide el costo del viaje extra.
// 2. Lectura por el Worker con token de lectura: latencia desde Lima, frío y caliente.
// 3. Casos negativos que DEBEN dar 401/403: sin token, firma alterada, vencido, de otra pieza,
//    token de escritura usado para leer, y acceso directo al endpoint S3 sin firma.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { createHmac } from "node:crypto";
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, fromRoot, need, opt, targetUrl } from "./lib/env.ts";
import { request } from "./lib/http.ts";
import { acquireLock, loadManifest, newRunId, saveRun } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { fmt, summary } from "./lib/stats.ts";

const target = opt("target", "local")!;
const base = targetUrl(target);
const n = Number(opt("n", "30"));
const thumb = flag("thumb");
const m = loadManifest(opt("manifest"));
const runId = newRunId(`E4-media-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const csv = new CsvWriter("e4_media.csv", runId, pf.origin.label, `bench/media.ts ${args.join(" ")}`);
const api = new Api(base);
await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
const w = (metrica: string, valor: number | string, unidad: string, cfg: Record<string, unknown> = {}, muestra: number | string = 1) =>
  csv.write({ experimento: metrica.startsWith("upload") ? "E9" : "E4", objetivo: target, config: cfg, metrica, muestra, valor, unidad });

// ---- fotos: reales (H7) o sintéticas (ruido PNG ~ tamaño de una foto comprimida)
function noisePng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let i = 0; i < raw.length; i++) raw[i] = i % (width * 3 + 1) === 0 ? 0 : (Math.random() * 256) | 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const photosDir = opt("photos");
const photos: { name: string; bytes: Buffer; type: string }[] = photosDir
  ? fs
      .readdirSync(fromRoot(photosDir))
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .map((f) => ({ name: f, bytes: fs.readFileSync(path.join(fromRoot(photosDir), f)), type: /png$/i.test(f) ? "image/png" : /webp$/i.test(f) ? "image/webp" : "image/jpeg" }))
  : Array.from({ length: Number(opt("synthetic", "3")) }, (_, i) => ({ name: `noise-${i}.png`, bytes: noisePng(900, 700), type: "image/png" }));
console.log(`${photos.length} fotos ${photosDir ? `de ${photosDir}` : "sintéticas"} · ${(photos.reduce((s, p) => s + p.bytes.length, 0) / 1024 / 1024).toFixed(1)} MB`);

const code = m.codesExisting[0];
const piece = json<{ items: { id: number }[] }>(await api.get(`/pieces/by-code/${encodeURIComponent(code)}`)).items[0];
const other = json<{ items: { id: number; collection_id: number }[] }>(await api.get(`/pieces/by-code/${encodeURIComponent(m.codesExisting[1])}`)).items[0];

// ---- E9: subidas
const uploaded: string[] = [];
for (const p of photos) {
  for (const route of ["presigned", "worker"] as const) {
    const t0 = performance.now();
    const s = await api.post("/media/upload", { piece_id: piece.id, content_type: p.type, bytes: p.bytes.length, path: route });
    if (!s.ok) {
      console.log(`✗ firma ${route}: HTTP ${s.status} ${s.body.toString().slice(0, 200)}`);
      continue;
    }
    const sig = json<{ url: string; key: string; headers: Record<string, string> }>(s);
    const put = await request(sig.url, { method: "PUT", body: p.bytes, headers: sig.headers, timeoutMs: 300_000 });
    const done = await api.post("/media/complete", { piece_id: piece.id, key: sig.key, bytes: p.bytes.length, content_type: p.type, path: route });
    const cfg = { route, thumb, bytes: p.bytes.length };
    w("upload_sign_ms", s.totalMs.toFixed(0), "ms", cfg, p.name);
    w("upload_put_ms", put.totalMs.toFixed(0), "ms", cfg, p.name);
    w("upload_put_status", put.status, "http", cfg, p.name);
    w("upload_total_ms", (performance.now() - t0).toFixed(0), "ms", cfg, p.name);
    w("upload_mbps", ((p.bytes.length * 8) / 1e6 / (put.totalMs / 1000)).toFixed(2), "Mbps", cfg, p.name);
    let thumbInfo = "";
    if (thumb && put.ok) {
      const tb = Buffer.from(Array.from({ length: 25_000 }, () => (Math.random() * 256) | 0));
      const tt = performance.now();
      const ts = json<{ url: string; key: string; headers: Record<string, string> }>(
        await api.post("/media/upload", { piece_id: piece.id, content_type: "image/webp", bytes: tb.length, thumb_of: sig.key }),
      );
      const tput = await request(ts.url, { method: "PUT", body: tb, headers: ts.headers });
      await api.post("/media/complete", { piece_id: piece.id, key: ts.key, bytes: tb.length, content_type: "image/webp", path: "presigned" });
      w("upload_thumb_ms", (performance.now() - tt).toFixed(0), "ms", cfg, p.name);
      thumbInfo = ` miniatura ${tput.status} ${(performance.now() - tt).toFixed(0)}ms`;
    }
    console.log(`${route.padEnd(9)} ${p.name.padEnd(16)} PUT ${put.status} ${(put.totalMs / 1000).toFixed(2)}s${thumbInfo} ${put.status >= 400 ? put.body.toString().slice(0, 120) : ""}`);
    if (put.ok && done.ok) uploaded.push(sig.key);
  }
}

// ---- E4: lectura por el Worker
const tok = json<{ token: string; items: { url: string; kind: string }[] }>(await api.post("/media/token", { piece_id: piece.id }));
const target0 = tok.items[0]?.url;
if (!target0) throw new Error("la pieza no tiene medios: falló la subida");
const cold = await request(target0, { agent: "fresh" });
w("read_first_ms", cold.totalMs.toFixed(0), "ms", { kind: "fresh-connection" });
const lat: number[] = [];
for (let i = 0; i < n; i++) {
  const r = await request(target0);
  lat.push(r.totalMs);
  w("read_ms", r.totalMs.toFixed(1), "ms", { status: r.status, bytes: r.bodyBytes, server: r.headers["server-timing"] }, i + 1);
}
const s = summary(lat);
console.log(`lectura vía Worker: primera ${cold.totalMs.toFixed(0)} ms · caliente p50=${fmt(s.p50)} p95=${fmt(s.p95)} ms (n=${s.n})`);

// ---- casos negativos (deben fallar)
const secret = need("MEDIA_TOKEN_SECRET");
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (payload: Record<string, unknown>) => {
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64(payload);
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
};
const now = Math.floor(Date.now() / 1000);
const keyPath = new URL(target0).pathname; // /m/<key>
const workerBase = new URL(target0).origin;
const goodClaims = JSON.parse(Buffer.from(tok.token.split(".")[1], "base64url").toString());
const cases: [string, string][] = [
  ["sin_token", `${workerBase}${keyPath}`],
  ["firma_alterada", `${workerBase}${keyPath}?t=${tok.token.slice(0, -3)}AAA`],
  ["vencido", `${workerBase}${keyPath}?t=${sign({ ...goodClaims, exp: now - 10 })}`],
  ["otra_pieza", `${workerBase}${keyPath}?t=${sign({ ...goodClaims, sub: String(other.id), col: String(other.collection_id) })}`],
  ["scope_write", `${workerBase}${keyPath}?t=${sign({ ...goodClaims, scope: "write" })}`],
  ["alg_none", `${workerBase}${keyPath}?t=${b64({ alg: "none", typ: "JWT" })}.${b64({ ...goodClaims })}.`],
];
if (process.env.S3_ENDPOINT && process.env.S3_BUCKET_MEDIA)
  cases.push(["s3_sin_firma", `${process.env.S3_ENDPOINT.replace(/\/$/, "")}/${process.env.S3_BUCKET_MEDIA}${keyPath.replace(/^\/m/, "")}`]);
// E9: la URL prefirmada firma tipo y tamaño. Subir otro tamaño u otro tipo con ella debe dar 403.
const probe = Buffer.alloc(1000);
const ps = json<{ url: string; headers: Record<string, string> }>(
  await api.post("/media/upload", { piece_id: piece.id, content_type: "image/png", bytes: probe.length, path: "presigned" }),
);
const uploadCases: [string, Buffer, Record<string, string>][] = [
  ["presign_otro_tamano", Buffer.alloc(5000), ps.headers],
  ["presign_otro_tipo", probe, { "content-type": "image/jpeg" }],
];
let allDenied = true;
for (const [name, body, headers] of uploadCases) {
  const r = await request(ps.url, { method: "PUT", body, headers, agent: "fresh" });
  const denied = r.status === 401 || r.status === 403;
  allDenied &&= denied;
  w(`deny:${name}`, r.status, "http", { expected: "403" });
  console.log(`  ${denied ? "✓" : "✗"} ${name.padEnd(19)} HTTP ${r.status}`);
}
for (const [name, url] of cases) {
  const r = await request(url, { agent: "fresh" });
  const denied = r.status === 401 || r.status === 403 || r.status === 400;
  allDenied &&= denied;
  w(`deny:${name}`, r.status, "http", { expected: "401/403" });
  console.log(`  ${denied ? "✓" : "✗"} ${name.padEnd(15)} HTTP ${r.status}`);
}
console.log(allDenied ? "E4 seguridad: PASA (todo denegado)" : "E4 seguridad: NO PASA");
saveRun(runId, { target, n, photos: photos.length, uploaded, health: pf.health, origin: pf.origin, latency: s });
console.log(`CSV: ${csv.file}`);
