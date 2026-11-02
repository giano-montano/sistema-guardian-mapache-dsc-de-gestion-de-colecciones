// Componente `piezas`: rutas de escritura. Montadas en /api/piezas. La lectura de la ficha es de `consulta`.
// Cada ruta declara su permiso en `middleware` y sus esquemas en `request` y `responses` (salen en el OpenAPI).
import { createRoute, OpenAPIHono, type z } from "@hono/zod-openapi";
import {
  Baja,
  EstadoCambio,
  IdEnRuta,
  IdentificadorAsignado,
  IdentificadorCambio,
  IdentificadorCorreccion,
  IdentificadorNuevo,
  Ok,
  PiezaCambios,
  PiezaCreada,
  PiezaNueva,
  RevisionCambio,
  RutaIdentificador,
} from "@matp/esquemas";
import { transaccion } from "../compartido/db";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno } from "../http/tipos";
import { agregarIdentificador, cambiarIdentificador, corregirIdentificador } from "./identificadores";
import { cambiarEstado, cambiarPieza, cambiarRevision, crearPieza, darDeBaja, restaurar } from "./servicio";

const ok = { 200: { description: "Guardado", ...json(Ok) } };

/**
 * RF-57: lo que el rol no ve tampoco lo cambia. La ficha no se lo muestra, así que llegaría vacío y borraría el valor
 * guardado: se descarta en silencio.
 */
function sinOcultos(cambios: z.infer<typeof PiezaCambios>, ocultos: ReadonlySet<string>) {
  if (!ocultos.size) return cambios;
  const oculto = (clave: string) => ocultos.has(clave);
  return {
    ...cambios,
    coleccionId: oculto("coleccion") ? undefined : cambios.coleccionId,
    regimenId: oculto("regimen_tenencia") ? undefined : cambios.regimenId,
    condicionesUso: oculto("regimen_tenencia") ? undefined : cambios.condicionesUso,
    ubicacionId: oculto("ubicacion") ? undefined : cambios.ubicacionId,
    valores: cambios.valores && Object.fromEntries(Object.entries(cambios.valores).filter(([clave]) => !oculto(clave))),
  };
}

export const rutasPiezas = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "post",
      path: "/",
      tags: ["piezas"],
      summary: "Registra una pieza con sus identificadores y los campos de la ficha (RF-01, RF-02, RF-03, RF-12)",
      middleware: [requierePermiso("piezas", "crear")] as const,
      request: { body: { required: true, ...json(PiezaNueva) } },
      responses: {
        201: { description: "Creada", ...json(PiezaCreada) },
        ...respuestasDeError(400, 401, 403, 409, 422),
      },
    }),
    async (c) => {
      const datos = c.req.valid("json");
      const id = await transaccion((tx) =>
        crearPieza(tx, datos, c.var.principal.usuarioId, { ocultos: c.var.principal.ocultos }),
      );
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({
      method: "patch",
      path: "/{id}",
      tags: ["piezas"],
      summary: "Edita la ficha: campos, colección, tenencia y ubicación (RF-01, RF-08, RF-09, RF-12, RF-14, RF-25)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(PiezaCambios) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const cambios = sinOcultos(c.req.valid("json"), c.var.principal.ocultos);
      await transaccion((tx) => cambiarPieza(tx, id, cambios, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/identificadores",
      tags: ["piezas"],
      summary: "Agrega un identificador con las reglas de su tipo; sin valor, el siguiente correlativo (RF-03, RF-04)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(IdentificadorNuevo) } },
      responses: {
        201: { description: "Asignado", ...json(IdentificadorAsignado) },
        ...respuestasDeError(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      const asignado = await transaccion((tx) => agregarIdentificador(tx, id, datos, c.var.principal.usuarioId));
      return c.json(asignado, 201);
    },
  )
  .openapi(
    createRoute({
      method: "put",
      path: "/{id}/identificadores/{identificadorId}",
      tags: ["piezas"],
      summary: "Corrige un identificador que no es inmutable (RF-03)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: RutaIdentificador, body: { required: true, ...json(IdentificadorCambio) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id, identificadorId } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarIdentificador(tx, id, identificadorId, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/identificadores/{identificadorId}/correccion",
      tags: ["piezas"],
      summary: "Corrige por excepción un identificador inmutable, con motivo (RF-05)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: RutaIdentificador, body: { required: true, ...json(IdentificadorCorreccion) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id, identificadorId } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => corregirIdentificador(tx, id, identificadorId, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/estado",
      tags: ["piezas"],
      summary: "Cambia el estado de la pieza, con motivo; queda en su historial (RF-22, RF-23)",
      middleware: [requierePermiso("piezas", "editar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(EstadoCambio) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarEstado(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/revision",
      tags: ["piezas"],
      summary: "Cambia el estado de revisión de un registro pendiente de curación (RF-40)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(RevisionCambio) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const datos = c.req.valid("json");
      await transaccion((tx) => cambiarRevision(tx, id, datos, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/baja",
      tags: ["piezas"],
      summary: "Da de baja la pieza, con motivo (RF-13)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta, body: { required: true, ...json(Baja) } },
      responses: { ...ok, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const baja = c.req.valid("json");
      await transaccion((tx) => darDeBaja(tx, id, baja, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/restaurar",
      tags: ["piezas"],
      summary: "Restaura una pieza dada de baja (RF-13)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,
      request: { params: IdEnRuta },
      responses: { ...ok, ...respuestasDeError(401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await transaccion((tx) => restaurar(tx, id, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  );
