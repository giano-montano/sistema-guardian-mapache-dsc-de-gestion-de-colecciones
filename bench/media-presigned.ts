// AWS académica (D-21): fotos con URL prefirmada de S3, sin Worker. Es el equivalente de E4/E9.
//
//   npx tsx bench/media-presigned.ts --target aws
//
// 1. Subida: POST /media/upload → PUT directo a S3 con tipo y tamaño firmados → POST /media/complete.
// 2. Lectura: POST /media/token → URL prefirmada de GET (credenciales temporales de LabRole). Latencia
//    desde Lima, Range (206) e If-None-Match (304).
// 3. Casos que DEBEN fallar: firma alterada, vigencia alterada, clave de otra pieza, sin firma, PUT con
//    otro tipo o con otro tamaño, usuario sin permiso sobre la colección, origen CORS ajeno y URL vencida
//    (el lab usa MEDIA_TOKEN_TTL_SECONDS=60).
import * as zlib from "node:zlib";
import { Api, json } from "./lib/client.ts";
import { CsvWriter } from "./lib/csv.ts";
import { args, flag, need, opt, targetUrl } from "./lib/env.ts";
import { request, type Timing } from "./lib/http.ts";
import { acquireLock, loadManifest, newRunId, saveRun, sleep } from "./lib/meta.ts";
import { preflight, printChecks } from "./lib/preflight.ts";
import { fmt, summary } from "./lib/stats.ts";

const target = opt("target", "aws")!;
const base = targetUrl(target);
const n = Number(opt("n", "20"));
const m = loadManifest(opt("manifest"));
const runId = newRunId(`E4-media-presigned-${target}`);
acquireLock(runId);
const pf = await preflight(target, base, { manifest: opt("manifest") });
printChecks(target, pf.checks);
if (!pf.ok && !flag("skip-preflight")) throw new Error("preflight falló");
const csv = new CsvWriter("e4_media.csv", runId, pf.origin.label, `bench/media-presigned.ts ${args.join(" ")}`);
const w = (metrica: string, valor: number | string, unidad: string, muestra: number | string = 1) =>
  csv.write({ experimento: metrica.startsWith("upload") ? "E9" : "E4", objetivo: target, config: { lectura: "presigned" }, metrica, muestra, valor, unidad });

const admin = new Api(base);
await admin.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));

// PNG de ruido (~1,9 MB, el tamaño de una foto comprimida): no hay fotos reales en el lab (RNF-18).
function noisePng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, k) => {
    let c = k;
    for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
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

const pieceOf = async (api: Api, code: string) => json<{ items: { id: number; collection_id: number }[] }>(await api.get(`/pieces/by-code/${encodeURIComponent(code)}`)).items[0];

async function subir(pieceId: number, foto: Buffer) {
  const up = await admin.post("/media/upload", { piece_id: pieceId, content_type: "image/png", bytes: foto.length });
  if (!up.ok) throw new Error(`upload: ${up.status} ${up.body.toString().slice(0, 200)}`);
  const s = json<{ key: string; url: string; headers: Record<string, string> }>(up);
  const put = await request(s.url, { method: "PUT", body: foto, headers: { "content-type": "image/png" }, timeoutMs: 120_000 });
  if (!put.ok) throw new Error(`PUT a S3: ${put.status} ${put.body.toString().slice(0, 300)}`);
  const done = await admin.post("/media/complete", { piece_id: pieceId, key: s.key, bytes: foto.length, content_type: "image/png", path: "presigned" });
  if (!done.ok) throw new Error(`complete: ${done.status}`);
  return { key: s.key, url: s.url, sign: up, put };
}

// ---- 1. Subida
const foto = noisePng(900, 700);
const p1 = await pieceOf(admin, m.codesExisting[0]);
const p2 = await pieceOf(admin, m.codesExisting[1]);
const u1 = await subir(p1.id, foto);
await subir(p2.id, noisePng(400, 300));
w("upload_sign_ms", u1.sign.totalMs.toFixed(1), "ms");
w("upload_put_ms", u1.put.totalMs.toFixed(1), "ms");
w("upload_bytes", foto.length, "B");
console.log(`subida: firma ${fmt(u1.sign.totalMs)} ms · PUT de ${(foto.length / 1048576).toFixed(1)} MB en ${fmt(u1.put.totalMs)} ms`);

// ---- 2. Lectura
const token = async (api: Api, pieceId: number) => api.post("/media/token", { piece_id: pieceId });
const t1 = await token(admin, p1.id);
const items1 = json<{ items: { url: string }[]; expires_in: number }>(t1);
const url1 = items1.items[0].url;
const url2 = json<{ items: { url: string }[] }>(await token(admin, p2.id)).items[0].url;
w("read_token_ms", t1.totalMs.toFixed(1), "ms");
const conToken = new URL(url1).searchParams.has("X-Amz-Security-Token");
console.log(`URL de lectura: vence en ${items1.expires_in} s · firmada con credenciales temporales (X-Amz-Security-Token): ${conToken}`);

const lecturas: number[] = [];
let primera: Timing | undefined;
for (let i = 0; i < n; i++) {
  const t = await request(url1, { agent: i === 0 ? "fresh" : undefined, timeoutMs: 60_000 });
  if (!t.ok) throw new Error(`GET: ${t.status}`);
  if (i === 0) primera = t;
  else lecturas.push(t.totalMs);
  w("read_ms", t.totalMs.toFixed(1), "ms", i);
}
const sLect = summary(lecturas);
console.log(`lectura de ${(foto.length / 1048576).toFixed(1)} MB: primera ${fmt(primera!.totalMs)} ms (conexión nueva) · caliente p50 ${fmt(sLect.p50)} ms, p95 ${fmt(sLect.p95)} ms (n=${lecturas.length})`);
const etag = String(primera!.headers.etag ?? "");

// ---- 3. Casos
const casos: { caso: string; esperado: string; t: Timing | { status: number } }[] = [];
const caso = (c: string, esperado: string, t: Timing | { status: number }) => casos.push({ caso: c, esperado, t });
const cambiar = (u: string, k: string, v: string) => {
  const x = new URL(u);
  x.searchParams.set(k, v);
  return x.toString();
};
caso("Range: bytes=0-1023", "206", await request(url1, { headers: { range: "bytes=0-1023" } }));
caso("If-None-Match con el ETag", "304", await request(url1, { headers: { "if-none-match": etag } }));
const sig = new URL(url1).searchParams.get("X-Amz-Signature")!;
caso("firma alterada", "403", await request(cambiar(url1, "X-Amz-Signature", (sig[0] === "a" ? "b" : "a") + sig.slice(1))));
caso("vigencia alterada (X-Amz-Expires=3600)", "403", await request(cambiar(url1, "X-Amz-Expires", "3600")));
const otraClave = new URL(url1);
otraClave.pathname = new URL(url2).pathname;
caso("firma de una pieza sobre la clave de otra", "403", await request(otraClave.toString()));
const sinFirma = new URL(url1);
sinFirma.search = "";
caso("objeto sin firma (bucket privado)", "403", await request(sinFirma.toString()));

const otraFoto = noisePng(300, 200);
const up = json<{ url: string }>(await admin.post("/media/upload", { piece_id: p1.id, content_type: "image/png", bytes: otraFoto.length }));
caso("PUT con otro tipo de contenido", "403", await request(up.url, { method: "PUT", body: otraFoto, headers: { "content-type": "image/jpeg" } }));
caso("PUT con otro tamaño", "403", await request(up.url, { method: "PUT", body: Buffer.concat([otraFoto, Buffer.alloc(1024)]), headers: { "content-type": "image/png" } }));

// Usuario de consulta sin permiso sobre la colección de alguna pieza (setup le da 6 de 8 colecciones)
const consulta = new Api(base);
await consulta.login("bench-consulta-01@lab.local", need("BENCH_USER_PASSWORD"));
let ajena: { id: number } | undefined;
for (const code of m.codesExisting.slice(0, 200)) {
  const visible = json<{ items: unknown[] }>(await consulta.get(`/pieces/by-code/${encodeURIComponent(code)}`)).items.length > 0;
  if (!visible) {
    ajena = await pieceOf(admin, code);
    if (ajena) break;
  }
}
if (ajena) caso("token de lectura de una pieza sin permiso (rol consulta)", "404", await token(consulta, ajena.id));

const obj = new URL(url1);
obj.search = "";
const pre = (origin: string) =>
  request(obj.toString(), { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET" } });
const corsPropio = await pre(base);
caso(`CORS desde la Function URL (allow-origin=${corsPropio.headers["access-control-allow-origin"] ?? "—"})`, "200", corsPropio);
caso("CORS desde un origen ajeno", "403", await pre("https://evil.example"));

console.log(`esperando ${items1.expires_in + 5} s para probar el vencimiento…`);
await sleep((items1.expires_in + 5) * 1000);
caso("URL vencida", "403", await request(url1));

let fallas = 0;
console.log("\ncaso".padEnd(62) + "esperado  obtenido");
for (const c of casos) {
  const ok = String(c.t.status) === c.esperado;
  if (!ok) fallas++;
  console.log(`${ok ? "✓" : "✗"} ${c.caso.padEnd(60)}${c.esperado.padEnd(10)}${c.t.status}`);
  w(`neg:${c.caso}`, c.t.status, `esperado ${c.esperado}`);
}
console.log(`\n${casos.length - fallas}/${casos.length} casos como se esperaba`);
saveRun(runId, { target, n, casos: casos.map((c) => ({ caso: c.caso, esperado: c.esperado, status: c.t.status })), lectura: sLect, health: pf.health, origin: pf.origin });
if (fallas) process.exitCode = 1;
