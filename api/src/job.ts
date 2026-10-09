// Entrada de Cloud Run Jobs (IMPORT_MODE=cloud_run_job): node dist/job.js <batchId>
// Misma imagen que el servicio. Si la tarea muere, Cloud Run la reintenta (maxRetries) y
// runBatch retoma desde el primer bloque pendiente.
import { makePool } from "./lib/db.js";
import { runBatch } from "./import/pipeline.js";

const batchId = process.argv[2];
if (!batchId) {
  console.error("uso: node dist/job.js <batchId>");
  process.exit(2);
}
const pool = makePool(undefined, 2);
const t0 = performance.now();
try {
  // Si el lease de un intento anterior sigue vigente, espera a que venza en vez de fallar.
  for (let i = 0; i < 20; i++) {
    const r = await runBatch(pool, batchId);
    console.log(JSON.stringify({ level: "info", msg: "job result", batchId, ...r, total_ms: Math.round(performance.now() - t0) }));
    if (r.status !== "busy") break;
    await new Promise((res) => setTimeout(res, 5000));
  }
} finally {
  await pool.end();
}
