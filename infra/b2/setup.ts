// D-12 — Buckets PRIVADOS de Backblaze B2, CORS para la subida prefirmada y ciclo de vida.
//   npx tsx infra/b2/setup.ts          (idempotente; se puede repetir desde cero en la cuenta del museo)
// API nativa de B2 (https://www.backblaze.com/apidocs, consultada el 2026-10-08):
//   b2_authorize_account → b2_list_buckets → b2_create_bucket (allPrivate) | b2_update_bucket.
// Requiere una Application Key con writeBuckets; si no la tiene, se avisa y se sigue con lo demás.
import { need } from "../../bench/lib/env.ts";

const DAY = 1;
const media = process.env.S3_BUCKET_MEDIA || "mapache-lab-media";
const backups = process.env.S3_BUCKET_BACKUPS || "mapache-lab-backups";
const origins = (process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean);

// Retención de respaldos ≈ 7 diarios + 4 semanales: backup.ts escribe pg/daily/ siempre y además
// pg/weekly/ los domingos. B2 oculta la versión a los N días de subida y la borra 1 día después.
const RULES: Record<string, object[]> = {
  [media]: [{ fileNamePrefix: "imports/", daysFromUploadingToHiding: 7 * DAY, daysFromHidingToDeleting: 1 }],
  [backups]: [
    { fileNamePrefix: "pg/daily/", daysFromUploadingToHiding: 7 * DAY, daysFromHidingToDeleting: 1 },
    { fileNamePrefix: "pg/weekly/", daysFromUploadingToHiding: 28 * DAY, daysFromHidingToDeleting: 1 },
  ],
};
// CORS: solo el bucket de fotos y solo si hay orígenes (el frontend). El bench no es un navegador.
const CORS: Record<string, object[]> = {
  [media]: origins.length
    ? [
        {
          corsRuleName: "subida-prefirmada",
          allowedOrigins: origins,
          allowedOperations: ["s3_put", "s3_get", "s3_head"],
          allowedHeaders: ["content-type", "authorization", "x-amz-*"],
          exposeHeaders: ["etag"],
          maxAgeSeconds: 3600,
        },
      ]
    : [],
  [backups]: [],
};

const basic = Buffer.from(`${need("S3_ACCESS_KEY_ID")}:${need("S3_SECRET_ACCESS_KEY")}`).toString("base64");
const authRes = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", { headers: { authorization: `Basic ${basic}` } });
const auth = (await authRes.json()) as {
  accountId: string;
  authorizationToken: string;
  apiInfo: { storageApi: { apiUrl: string; s3ApiUrl: string; capabilities: string[] } };
  code?: string;
  message?: string;
};
if (!authRes.ok) throw new Error(`b2_authorize_account: ${authRes.status} ${auth.code} ${auth.message}`);
const { apiUrl, s3ApiUrl, capabilities } = auth.apiInfo.storageApi;
console.log(`endpoint S3: ${s3ApiUrl}`);
if (process.env.S3_ENDPOINT && process.env.S3_ENDPOINT.replace(/\/$/, "") !== s3ApiUrl) console.warn(`  ⚠ S3_ENDPOINT en .env no coincide con ${s3ApiUrl}`);

async function call<T>(name: string, body: object): Promise<T> {
  const r = await fetch(`${apiUrl}/b2api/v3/${name}`, { method: "POST", headers: { authorization: auth.authorizationToken }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${name}: ${r.status} ${j.code} ${j.message}`);
  return j as T;
}

type Bucket = { bucketId: string; bucketName: string; bucketType: string };
const canWrite = capabilities.includes("writeBuckets");
if (!canWrite)
  console.warn("  ⚠ La Application Key no tiene writeBuckets: crea a mano los dos buckets como PRIVADOS, o crea una clave con ese permiso (HUMAN_STEPS 4b).");

const existing = new Map((await call<{ buckets: Bucket[] }>("b2_list_buckets", { accountId: auth.accountId })).buckets.map((b) => [b.bucketName, b]));
for (const name of [media, backups]) {
  const settings = { bucketType: "allPrivate", lifecycleRules: RULES[name], corsRules: CORS[name] };
  let b = existing.get(name);
  if (!canWrite) {
    console.log(`${name}: ${b ? b.bucketType : "NO EXISTE"}`);
    continue;
  }
  if (!b) b = await call<Bucket>("b2_create_bucket", { accountId: auth.accountId, bucketName: name, ...settings });
  else b = await call<Bucket>("b2_update_bucket", { accountId: auth.accountId, bucketId: b.bucketId, ...settings });
  console.log(`${name}: ${b.bucketType}${b.bucketType === "allPrivate" ? " ✓" : "  ✗ DEBE SER allPrivate (RF-50)"}`);
}
