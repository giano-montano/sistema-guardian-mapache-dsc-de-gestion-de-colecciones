import { Hono } from "hono";
import { compress } from "hono/compress";
import { auth } from "./auth.js";
import { config, publicConfig } from "./config.js";
import { instance, mb, requestMetrics } from "./lib/metrics.js";
import { imports, internal } from "./routes/imports.js";
import { pieces } from "./routes/pieces.js";
import { lab } from "./routes/lab.js";
import { media } from "./routes/media.js";
import { exporter } from "./routes/export.js";
import { semantic } from "./routes/semantic.js";

export const app = new Hono();

app.use("*", requestMetrics);
if (config.compress) app.use("*", compress());

/** GET /health — NO toca la BD (AGENTS.md). Devuelve lo necesario para clasificar frío/caliente. */
app.get("/health", (c) =>
  c.json({
    ok: true,
    instance: { id: instance.id, seq: instance.seq, uptimeMs: Date.now() - instance.startedAt, bootMs: instance.bootMs },
    rssMb: mb(process.memoryUsage.rss()),
    node: process.version,
    config: publicConfig(),
  }),
);

// El alta pública de usuarios está cerrada (RF-50: uso interno); se crean con /lab/users.
app.on(["POST"], "/api/auth/sign-up/*", (c) => c.json({ error: "registro deshabilitado" }, 403));
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.route("/imports", imports);
app.route("/internal", internal);
app.route("/pieces", pieces);
app.route("/media", media);
app.route("/export", exporter);
app.route("/search/semantic", semantic);
app.route("/lab", lab);

app.notFound((c) => c.json({ error: "no encontrado" }, 404));
app.onError((err, c) => {
  console.error(JSON.stringify({ level: "error", msg: err.message, path: c.req.path, stack: err.stack?.split("\n").slice(0, 4) }));
  return c.json({ error: err.message }, 500);
});
