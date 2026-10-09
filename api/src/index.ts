import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { assertServerConfig, config, publicConfig } from "./config.js";
import { pool } from "./lib/db.js";
import { instance } from "./lib/metrics.js";
import { resumeStale } from "./import/runner.js";

assertServerConfig();

const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  console.log(JSON.stringify({ level: "info", msg: "listening", port: info.port, bootMs: Math.round(performance.now()), instance: instance.id, config: publicConfig() }));
});

// Reanudación de lotes cortados: se espera a que venza el lease del runner anterior.
if (config.import.resumeOnBoot) {
  setTimeout(() => {
    resumeStale(pool).catch((e) => console.error(JSON.stringify({ level: "error", msg: "resumeStale", err: e.message })));
  }, (config.import.leaseSeconds + 2) * 1000).unref();
}

// Cloud Run envía SIGTERM y da 10 s; Render, 30 s. Se cierra el servidor y el pool en orden.
const shutdown = (sig: string) => {
  console.log(JSON.stringify({ level: "info", msg: "shutdown", sig, instance: instance.id, seq: instance.seq }));
  server.close();
  pool.end().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
