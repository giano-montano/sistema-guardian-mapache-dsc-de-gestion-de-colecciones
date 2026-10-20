// Almacenamiento de objetos S3 compatible (D-12: Backblaze B2). Solo firma: los bytes de las fotos no
// pasan por la API. Direcciones path-style (`${endpoint}/${bucket}/${key}`), que B2 acepta.
import { AwsClient } from "aws4fetch";
import { config } from "../config.js";

let client: AwsClient | undefined;

export const s3Configured = () => Boolean(config.s3.endpoint && config.s3.accessKeyId && config.s3.secretAccessKey);

export function s3(): AwsClient {
  if (!s3Configured()) throw new Error("faltan S3_ENDPOINT / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY");
  client ??= new AwsClient({
    accessKeyId: config.s3.accessKeyId,
    secretAccessKey: config.s3.secretAccessKey,
    sessionToken: config.s3.sessionToken || undefined,
    service: "s3",
    region: config.s3.region,
  });
  return client;
}

export const objectUrl = (bucket: string, key: string) => `${config.s3.endpoint.replace(/\/$/, "")}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

/**
 * URL prefirmada. Los headers que se pasan quedan firmados (allHeaders): el cliente debe mandarlos
 * iguales. Sin allHeaders, aws4fetch firma solo `host` y B2 acepta cualquier tipo y tamaño (probado el
 * 2026-10-08); con content-type y content-length firmados, B2 responde 403 si no coinciden.
 */
export async function presign(method: "GET" | "PUT", bucket: string, key: string, ttlSeconds: number, headers: Record<string, string> = {}) {
  const url = new URL(objectUrl(bucket, key));
  url.searchParams.set("X-Amz-Expires", String(ttlSeconds));
  const signed = await s3().sign(new Request(url, { method, headers }), { aws: { signQuery: true, allHeaders: true } });
  return signed.url;
}
