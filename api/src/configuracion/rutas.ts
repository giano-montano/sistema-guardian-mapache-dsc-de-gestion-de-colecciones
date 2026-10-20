// Componente `configuracion`. Montadas en /api/configuracion.
// PROTOTIPO DE ARQUITECTURA: solo lista los tipos de identificador, que la ficha necesita. Configurarlos (RF-55)
// y el resto del componente (RF-54, RF-56, RF-58, RF-59) faltan.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { TipoIdentificador } from "@matp/esquemas";
import { pool } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import type { Entorno } from "../http/tipos";

export const rutasConfiguracion = new OpenAPIHono<Entorno>().openapi(
  createRoute({
    method: "get",
    path: "/tipos-identificador",
    tags: ["configuracion"],
    summary: "Tipos de identificador activos",
    responses: { 200: { description: "Tipos", ...json(z.array(TipoIdentificador)) }, ...respuestasDeError(401) },
  }),
  async (c) => {
    const { rows } = await pool.query<z.infer<typeof TipoIdentificador>>(
      `select id, nombre, unico, inmutable from tipo_identificador where activo order by id`,
    );
    return c.json(rows, 200);
  },
);
