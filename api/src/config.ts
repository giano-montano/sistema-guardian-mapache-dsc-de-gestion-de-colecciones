import { envFile } from "./lib/env.js";
// Toda la variación entre runtimes (local, Render, Vercel) entra por variables de entorno.
// Una sola imagen; nada de "if cloudrun" en el código salvo lo que el entorno declara.

const env = process.env;
const bool = (v: string | undefined, def = false) => (v === undefined || v === "" ? def : ["1", "true", "yes", "on"].includes(v.toLowerCase()));
const num = (v: string | undefined, def: number) => (v === undefined || v === "" ? def : Number(v));

export type ImportMode = "inline" | "after_response" | "worker_thread" | "cloud_tasks" | "cloud_run_job";
const IMPORT_MODES: ImportMode[] = ["inline", "after_response", "worker_thread", "cloud_tasks", "cloud_run_job"];

function required(name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

export const config = {
  runtime: env.RUNTIME_NAME || (env.AWS_LAMBDA_FUNCTION_NAME ? "lambda" : env.K_SERVICE ? "cloudrun" : env.RENDER ? "render" : env.VERCEL ? "vercel" : "local"),
  // Metadatos que el propio proveedor inyecta: sirven para que el bench verifique dónde corrió cada muestra.
  platform: {
    kService: env.K_SERVICE,
    kRevision: env.K_REVISION,
    cloudRunJob: env.CLOUD_RUN_JOB,
    cloudRunTaskIndex: env.CLOUD_RUN_TASK_INDEX,
    renderServiceId: env.RENDER_SERVICE_ID,
    renderInstanceId: env.RENDER_INSTANCE_ID,
    vercelEnv: env.VERCEL_ENV,
    vercelDeploymentId: env.VERCEL_DEPLOYMENT_ID,
    lambdaFunction: env.AWS_LAMBDA_FUNCTION_NAME,
    lambdaMemoryMb: env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE,
    region: env.GCP_REGION || env.RENDER_REGION || env.VERCEL_REGION || env.AWS_REGION || undefined,
  },
  gitSha: env.GIT_SHA || "dev",
  port: num(env.PORT, 8080),
  databaseUrl: env.DATABASE_URL || "",
  databaseUrlDirect: env.DATABASE_URL_DIRECT || env.DATABASE_URL || "",
  dbPoolMax: num(env.DB_POOL_MAX, 5),
  dbStatementTimeoutMs: num(env.DB_STATEMENT_TIMEOUT_MS, 30_000),
  // Prepared statements con nombre: se activan para probar el pooler en modo transacción (E2).
  dbNamedStatements: bool(env.DB_NAMED_STATEMENTS, false),
  compress: bool(env.COMPRESS, true),
  auth: {
    secret: env.BETTER_AUTH_SECRET || "",
    url: env.BETTER_AUTH_URL || `http://localhost:${num(env.PORT, 8080)}`,
    cookieCache: bool(env.AUTH_COOKIE_CACHE, false),
    trustedOrigins: (env.AUTH_TRUSTED_ORIGINS || "").split(",").filter(Boolean),
    // Header con la IP real del cliente detrás del proxy del runtime (rate limit de BetterAuth).
    ipHeaders: (env.AUTH_IP_HEADERS || "x-forwarded-for").split(",").filter(Boolean),
  },
  // D-12: objetos en un almacenamiento S3 compatible (Backblaze B2), buckets privados.
  // AWS académica (D-21): S3 con las credenciales temporales del rol de la Lambda (LabRole), que el
  // runtime pone en AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN.
  s3: {
    endpoint: env.S3_ENDPOINT || "",
    region: env.S3_REGION || "us-east-005",
    accessKeyId: env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY || "",
    sessionToken: env.S3_ACCESS_KEY_ID ? "" : env.AWS_SESSION_TOKEN || "",
    bucketMedia: env.S3_BUCKET_MEDIA || "mapache-lab-media",
  },
  media: {
    tokenSecret: env.MEDIA_TOKEN_SECRET || "",
    ttlSeconds: num(env.MEDIA_TOKEN_TTL_SECONDS, 300),
    workerUrl: env.MEDIA_WORKER_URL || "",
    // "worker": token HS256 que valida el Worker (gratuita). "presigned": URL prefirmada de S3 (AWS académica, D-21).
    readMode: env.MEDIA_READ_MODE === "presigned" ? "presigned" : "worker",
    maxUploadBytes: num(env.MEDIA_MAX_UPLOAD_BYTES, 15 * 1024 * 1024),
    // Tope propio de fotos + miniaturas: B2 sin tarjeta no permite fijar topes y no documenta qué hace
    // al pasar los 10 GB gratis, así que la API no deja llegar (los respaldos usan el resto).
    quotaBytes: num(env.MEDIA_QUOTA_BYTES, 8 * 1024 ** 3),
  },
  import: {
    mode: (IMPORT_MODES.includes(env.IMPORT_MODE as ImportMode) ? env.IMPORT_MODE : "inline") as ImportMode,
    parseInWorker: bool(env.PARSE_IN_WORKER, false),
    chunkSize: num(env.IMPORT_CHUNK_SIZE, 500),
    leaseSeconds: num(env.IMPORT_LEASE_SECONDS, 60),
    resumeOnBoot: bool(env.RESUME_ON_BOOT, true),
    // Sin proceso de larga vida (Vercel) no hay "al arrancar": el lote con lease vencido se retoma
    // cuando alguien consulta su estado (GET /imports/:id).
    resumeOnRead: bool(env.RESUME_ON_READ, true),
    audit: bool(env.AUDIT_IMPORT, true),
    maxUploadBytes: num(env.IMPORT_MAX_UPLOAD_BYTES, 25 * 1024 * 1024),
  },
  internalTaskToken: env.INTERNAL_TASK_TOKEN || "",
  labAdminToken: env.LAB_ADMIN_TOKEN || "",
  labAllowCrash: bool(env.LAB_ALLOW_CRASH, false),
  labAllowReset: bool(env.LAB_ALLOW_RESET, false),
  gcp: {
    projectId: env.GCP_PROJECT_ID || "",
    region: env.GCP_REGION || "",
    tasksQueue: env.CLOUD_TASKS_QUEUE || "",
    tasksServiceAccount: env.CLOUD_TASKS_SA || "",
    runJob: env.CLOUD_RUN_JOB_NAME || "",
    selfUrl: env.SELF_URL || "",
  },
  embeddings: {
    provider: env.EMBEDDINGS_PROVIDER || "",
    apiKey: env.EMBEDDINGS_API_KEY || "",
    model: env.EMBEDDINGS_MODEL || "",
    dim: num(env.EMBEDDINGS_DIM, 0),
    accountId: env.CLOUDFLARE_ACCOUNT_ID || "",
    cfToken: env.CLOUDFLARE_AI_TOKEN || env.CLOUDFLARE_API_TOKEN || "",
  },
  vector: {
    service: env.VECTOR_SERVICE || "pgvector",
    url: env.VECTOR_SERVICE_URL || "",
    apiKey: env.VECTOR_SERVICE_API_KEY || "",
    index: env.VECTOR_SERVICE_INDEX || "pieces",
  },
};

export function assertServerConfig() {
  required("DATABASE_URL");
  required("BETTER_AUTH_SECRET");
  if (config.auth.secret.length < 32) throw new Error("BETTER_AUTH_SECRET debe tener al menos 32 caracteres");
}

// Resumen sin secretos: se devuelve en /health para que el bench registre la configuración real.
export function publicConfig() {
  return {
    runtime: config.runtime,
    gitSha: config.gitSha,
    platform: config.platform,
    importMode: config.import.mode,
    mediaReadMode: config.media.readMode,
    parseInWorker: config.import.parseInWorker,
    chunkSize: config.import.chunkSize,
    dbPoolMax: config.dbPoolMax,
    dbNamedStatements: config.dbNamedStatements,
    authCookieCache: config.auth.cookieCache,
    compress: config.compress,
    audit: config.import.audit,
    embeddings: config.embeddings.provider ? `${config.embeddings.provider}:${config.embeddings.model}:${config.embeddings.dim}` : null,
    vector: config.vector.service,
    s3Host: safeHost(config.s3.endpoint),
    dbHost: safeHost(config.databaseUrl),
    envFile,
  };
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}
