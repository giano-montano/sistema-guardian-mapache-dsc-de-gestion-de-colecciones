// Componente `http` (D-16): monta las rutas de todos los componentes bajo /api (D-13), valida la sesión y arma la
// política. La misma app corre en todas las plataformas; solo cambia la entrada (lambda.ts, vercel.ts, node.ts).
import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { rutasAcceso } from "../acceso/rutas";
import { rutasAdjuntos } from "../adjuntos/rutas";
import { rutasAuditoria } from "../auditoria/rutas";
import { rutasImportacion } from "../importacion/rutas";
import { rutasIa } from "../ia/rutas";
import { rutasReportes } from "../reportes/rutas";
import { auth } from "../autenticacion/auth";
import { rutasSesion } from "../autenticacion/rutas";
import { config } from "../config";
import { rutasConfiguracion } from "../configuracion/rutas";
import { rutasConsulta } from "../consulta/rutas";
import { rutasPiezas } from "../piezas/rutas";
import { rutasColecciones, rutasUbicaciones } from "../piezas/rutas-catalogos";
import { rutasVocabularios } from "../vocabularios/rutas";
import { manejarError } from "./errores";
import { requiereSesion } from "./sesion";
import type { Entorno } from "./tipos";

const base = new OpenAPIHono<Entorno>({
  // Un error de validación de zod sale como 400 con el campo y el mensaje, que la SPA muestra.
  defaultHook: (resultado, c) => {
    if (!resultado.success)
      return c.json(
        {
          error: "Revisa los datos",
          detalles: resultado.error.issues.map((i) => ({ campo: i.path.join("."), mensaje: i.message })),
        },
        400,
      );
  },
});

base.onError(manejarError);
base.notFound((c) => c.json({ error: "No existe" }, 404));
base.use("/api/*", bodyLimit({ maxSize: config.maxBytesCuerpo }));

// Rutas públicas. Van ANTES de requiereSesion: en Hono, el orden de registro es el orden de ejecución.
// /api/salud no toca la BD, para no despertar a Neon en la gratuita.
base.get("/api/salud", (c) => c.json({ ok: true, version: config.gitSha }));
// De BetterAuth solo se exponen estas rutas. Las demás (update-user, change-password, sign-in/email…) cambian
// usuarios sin pasar por `acceso` ni por la auditoría (D-17): cada una se agrega aquí cuando se construya con ella.
const RUTAS_AUTH = new Set(["POST /api/auth/sign-in/username", "POST /api/auth/sign-out", "GET /api/auth/get-session"]);
base.on(["GET", "POST"], "/api/auth/*", (c) =>
  RUTAS_AUTH.has(`${c.req.method} ${c.req.path}`) ? auth.handler(c.req.raw) : c.json({ error: "No existe" }, 404),
);
base.doc31("/api/openapi.json", {
  openapi: "3.1.0",
  info: { title: "API del Sistema de Gestión de Colecciones (MATP)", version: config.gitSha },
});

// Todo lo que sigue exige sesión.
base.use("/api/*", requiereSesion);

export const app = base
  .route("/api/sesion", rutasSesion)
  .route("/api/acceso", rutasAcceso)
  .route("/api/configuracion", rutasConfiguracion)
  .route("/api/piezas", rutasPiezas)
  .route("/api/colecciones", rutasColecciones)
  .route("/api/ubicaciones", rutasUbicaciones)
  .route("/api/adjuntos", rutasAdjuntos)
  .route("/api/consulta", rutasConsulta)
  .route("/api/vocabularios", rutasVocabularios)
  .route("/api/auditoria", rutasAuditoria)
  .route("/api/importacion", rutasImportacion)
  .route("/api/reportes", rutasReportes)
  .route("/api/ia", rutasIa);

export type AppType = typeof app;
