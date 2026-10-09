// Punto de entrada del worker_thread: parseo o aplicación fuera del event loop principal, para
// que las búsquedas concurrentes no esperen a SheetJS (E1, "búsqueda bajo importación").
import { parentPort, workerData } from "node:worker_threads";
import { makePool } from "../lib/db.js";
import { runBatch, stageBatch } from "./pipeline.js";

process.env.LAB_THREAD = "worker_thread";
const { task, batchId } = workerData as { task: "stage" | "apply"; batchId: string };
const pool = makePool(undefined, 2);
try {
  const result = task === "stage" ? await stageBatch(pool, batchId) : await runBatch(pool, batchId);
  parentPort?.postMessage({ ok: true, result });
} catch (e) {
  parentPort?.postMessage({ ok: false, error: (e as Error).message });
} finally {
  await pool.end();
}
