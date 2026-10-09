// Patrones de segundo plano (E1.8, D-05). El mismo runBatch idempotente se dispara de 5 maneras:
//
//   inline          el request de aprobación espera hasta el final (CPU garantizada en Cloud Run).
//   after_response  responde 202 y sigue en una promesa suelta. En Cloud Run con facturación por
//                   request la CPU se estrangula tras responder: es el antipatrón que se quiere medir.
//   worker_thread   responde 202 y aplica en un worker_thread (Render, o Cloud Run por instancia).
//   cloud_tasks     encola una tarea HTTP que llama a /internal/imports/:id/run (deadline máx. 30 min).
//   cloud_run_job   ejecuta un Cloud Run Job con la misma imagen: node dist/job.js <batchId>.
import { Worker } from "node:worker_threads";
import type pg from "pg";
import { config, type ImportMode } from "../config.js";
import { q } from "../lib/db.js";
import { runBatch } from "./pipeline.js";

const ext = import.meta.url.endsWith(".ts") ? ".ts" : ".js";

export function runInThread(task: "stage" | "apply", batchId: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(`./thread${ext}`, import.meta.url), { workerData: { task, batchId } });
    w.once("message", (m: { ok: boolean; result?: Record<string, unknown>; error?: string }) =>
      m.ok ? resolve(m.result ?? {}) : reject(new Error(m.error)),
    );
    w.once("error", reject);
    w.once("exit", (code) => code !== 0 && reject(new Error(`worker salió con código ${code}`)));
  });
}

export async function dispatchApply(db: pg.Pool, batchId: string, mode: ImportMode): Promise<{ async: boolean; result?: unknown }> {
  switch (mode) {
    case "inline":
      return { async: false, result: await runBatch(db, batchId) };
    case "after_response":
      setImmediate(() => runBatch(db, batchId).catch(() => {}));
      return { async: true };
    case "worker_thread":
      runInThread("apply", batchId).catch((e) => console.error(JSON.stringify({ level: "error", msg: "apply thread", err: e.message })));
      return { async: true };
    case "cloud_tasks":
      return { async: true, result: await enqueueCloudTask(batchId) };
    case "cloud_run_job":
      return { async: true, result: await runCloudRunJob(batchId) };
  }
}

// --- GCP sin SDK: token del servidor de metadatos + REST. Menos dependencias y menos arranque en frío.
async function metadataToken(): Promise<string> {
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
    headers: { "Metadata-Flavor": "Google" },
  });
  if (!r.ok) throw new Error(`metadata token: ${r.status}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

async function enqueueCloudTask(batchId: string) {
  const { projectId, region, tasksQueue, selfUrl } = config.gcp;
  if (!projectId || !region || !tasksQueue || !selfUrl) throw new Error("faltan GCP_PROJECT_ID, GCP_REGION, CLOUD_TASKS_QUEUE o SELF_URL");
  const parent = `projects/${projectId}/locations/${region}/queues/${tasksQueue}`;
  const body = {
    task: {
      // Sin nombre explícito: una tarea duplicada no hace daño porque runBatch toma un lease
      // y los bloques ya hechos se saltan.
      dispatchDeadline: "1800s",
      httpRequest: {
        httpMethod: "POST",
        url: `${selfUrl}/internal/imports/${batchId}/run`,
        headers: { "x-internal-token": config.internalTaskToken, "content-type": "application/json" },
        ...(config.gcp.tasksServiceAccount ? { oidcToken: { serviceAccountEmail: config.gcp.tasksServiceAccount, audience: selfUrl } } : {}),
      },
    },
  };
  const t0 = performance.now();
  const r = await fetch(`https://cloudtasks.googleapis.com/v2/${parent}/tasks`, {
    method: "POST",
    headers: { authorization: `Bearer ${await metadataToken()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(`cloud tasks ${r.status}: ${JSON.stringify(out)}`);
  return { task: (out as { name: string }).name, enqueue_ms: Math.round(performance.now() - t0) };
}

async function runCloudRunJob(batchId: string) {
  const { projectId, region, runJob } = config.gcp;
  if (!projectId || !region || !runJob) throw new Error("faltan GCP_PROJECT_ID, GCP_REGION o CLOUD_RUN_JOB_NAME");
  const t0 = performance.now();
  const r = await fetch(`https://run.googleapis.com/v2/projects/${projectId}/locations/${region}/jobs/${runJob}:run`, {
    method: "POST",
    headers: { authorization: `Bearer ${await metadataToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ overrides: { containerOverrides: [{ args: ["dist/job.js", batchId] }] } }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(`cloud run job ${r.status}: ${JSON.stringify(out)}`);
  return { operation: (out as { name: string }).name, start_ms: Math.round(performance.now() - t0) };
}

/** Al arrancar: retoma lotes cuyo lease venció (instancia muerta a mitad de lote). */
export async function resumeStale(db: pg.Pool) {
  const { rows } = await q<{ id: string }>(
    db,
    `select id from import_batch where status = 'applying' and (lease_until is null or lease_until < now())
       and mode in ('inline', 'after_response', 'worker_thread')`,
  );
  for (const r of rows) {
    console.log(JSON.stringify({ level: "info", msg: "resume stale batch", batchId: r.id }));
    runBatch(db, r.id).catch((e) => console.error(JSON.stringify({ level: "error", msg: "resume", err: e.message })));
  }
  return rows.length;
}
