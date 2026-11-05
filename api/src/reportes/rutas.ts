// Componente `reportes` (RF-45 a RF-49): montadas en /api/reportes. Ver un reporte pide `consulta:ver`; descargarlo y
// exportar una búsqueda, `consulta:exportar`; exportar todo el catálogo, `configuracion:exportar` (ERS). Todo respeta la
// visibilidad del rol (RF-57): lo que no ve no sale en pantalla ni en los archivos.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  DescargaCatalogo,
  DescargaReporte,
  FiltroReporte,
  FiltrosPiezas,
  principalesYResto,
  ReporteAgrupado,
  ReporteIncompletas,
  ReporteInventario,
  TIPOS_REPORTE,
  TITULOS_REPORTE,
} from "@matp/esquemas";
import { pool } from "../compartido/db";
import { firmador, mediosConfigurados } from "../compartido/medios";
import { config } from "../config";
import { condicionesDeBusqueda } from "../consulta/servicio";
import { json, respuestasDeError } from "../http/openapi";
import { requierePermiso } from "../http/sesion";
import type { Entorno, Principal } from "../http/tipos";
import {
  agrupado,
  alcance,
  columnasCompletas,
  completitud,
  incompletas,
  incompletasDelAlcance,
  inventario,
  piezasCompletas,
  type PiezaDeReporte,
  piezasDelAlcance,
  porColeccion,
  resumen,
  sinOcultos,
} from "./datos";
import { aCsv, descargar, descargarPorPartes, TIPO } from "../compartido/descargas";
import { aExcel, aPdf, type Documento, tablaAExcel } from "./formatos";

const archivo = (formato: string) => ({ [formato]: { schema: z.string().openapi({ format: "binary" }) } });
const hoy = () => new Date().toISOString().slice(0, 10);

/** Las columnas de una pieza en los reportes, sin las que el rol no ve. */
function columnasPieza(ocultos: ReadonlySet<string>) {
  const todas = [
    ["identificadores", "Identificadores"],
    ["denominacion", "Denominación"],
    ["coleccion", "Colección"],
    ["estado", "Estado"],
    ["ubicacion", "Ubicación"],
  ] as const;
  return todas.filter(([clave]) => !ocultos.has(clave));
}

/** Las cifras del alcance como [etiqueta, valor], sin las que el rol no ve. */
function cifrasDe(r: Awaited<ReturnType<typeof resumen>>): [string, string][] {
  const n = (v: number) => v.toLocaleString("es-PE");
  const lista: [string, number | null][] = [
    ["Piezas", r.piezas],
    ["Incompletas", r.incompletas],
    ["Sin colección", r.sinColeccion],
    ["Sin estado", r.sinEstado],
    ["Sin ubicación", r.sinUbicacion],
  ];
  return lista.flatMap(([etiqueta, valor]) => (valor === null ? [] : [[etiqueta, n(valor)] as [string, string]]));
}

/** El reporte entero (todas sus piezas) como documento para Excel o PDF. */
async function documento(
  tipo: (typeof TIPOS_REPORTE)[number],
  coleccionId: number | undefined,
  principal: Principal,
): Promise<Documento> {
  const a = await alcance(coleccionId, principal);
  const columnas = columnasPieza(principal.ocultos);
  const fila = (p: PiezaDeReporte) => columnas.map(([clave]) => String(p[clave] ?? ""));
  const todas = async <T extends PiezaDeReporte>(piezas: AsyncIterable<T[]>) => {
    const filas: T[] = [];
    for await (const bloque of piezas) filas.push(...bloque.map((p) => sinOcultos(p, principal.ocultos)));
    return filas;
  };

  if (tipo === "inventario") {
    const [piezas, cifras, colecciones] = await Promise.all([
      todas(piezasDelAlcance(a)),
      resumen(a, principal),
      porColeccion(a, principal),
    ]);
    const grupos = (colecciones ?? []).map((c) => ({ etiqueta: c.coleccion ?? "(sin colección)", valor: c.total }));
    return {
      cabecera: {
        titulo: TITULOS_REPORTE.inventario,
        generadoEn: new Date().toISOString(),
        filtros: a.filtros,
        total: piezas.length,
      },
      cifras: cifrasDe(cifras),
      ...(colecciones && { grafico: { titulo: "Piezas por colección", barras: principalesYResto(grupos) } }),
      secciones: [
        ...(colecciones
          ? [
              {
                titulo: "Piezas por colección",
                columnas: ["Colección", "Piezas"],
                filas: grupos.map((g) => [g.etiqueta, String(g.valor)]),
              },
            ]
          : []),
        { titulo: "Piezas", columnas: columnas.map(([, t]) => t), filas: piezas.map(fila) },
      ],
    };
  }
  if (tipo === "estados" || tipo === "ubicaciones") {
    const datos = await agrupado(tipo, a, principal);
    const clave = tipo === "estados" ? "estado" : "ubicacion";
    const piezas = await todas(piezasDelAlcance(a));
    const etiquetaDe = (g: string | null) => g ?? (tipo === "estados" ? "(sin estado)" : "(sin ubicación)");
    return {
      cabecera: datos,
      cifras: cifrasDe(datos.resumen),
      grafico: {
        titulo: datos.titulo,
        barras: principalesYResto(datos.grupos.map((g) => ({ etiqueta: etiquetaDe(g.grupo), valor: g.total }))),
      },
      secciones: [
        {
          titulo: "Resumen",
          columnas: ["Grupo", "Piezas"],
          filas: datos.grupos.map((g) => [etiquetaDe(g.grupo), String(g.total)]),
        },
        ...datos.grupos.map((g) => ({
          titulo: `${etiquetaDe(g.grupo)}: ${g.total} piezas`,
          columnas: columnas.map(([, t]) => t),
          filas: piezas.filter((p) => (p[clave] ?? null) === g.grupo).map(fila),
        })),
      ],
    };
  }
  const [datos, piezas] = await Promise.all([completitud(a, principal), todas(incompletasDelAlcance(a, principal))]);
  return {
    cabecera: datos,
    cifras: cifrasDe(datos.resumen),
    grafico: {
      // Las 12 colecciones con menor completitud: las que más trabajo piden (la tabla de abajo trae todas).
      titulo: "Completitud por colección (las 12 más bajas)",
      barras: datos.completitud
        .map((c) => ({ etiqueta: c.coleccion ?? "(sin colección)", valor: c.porcentaje }))
        .sort((a, b) => a.valor - b.valor)
        .slice(0, 12),
      maximo: 100,
      sufijo: "\u00a0%",
    },
    secciones: [
      {
        titulo: "Completitud por colección",
        columnas: ["Colección", "Piezas", "Incompletas", "Completitud (%)"],
        filas: datos.completitud.map((c) => [
          c.coleccion ?? "(sin colección)",
          String(c.piezas),
          String(c.incompletas),
          String(c.porcentaje),
        ]),
      },
      {
        titulo: "Piezas incompletas",
        columnas: [...columnas.map(([, t]) => t), "Le falta"],
        filas: piezas.map((p) => [...fila(p), (p.faltantes as string[]).join(", ")]),
      },
    ],
  };
}

/** El nombre y el logo de la institución para el PDF (RF-59). Sin bucket o con WebP, va sin logo. */
async function institucion() {
  const { rows } = await pool.query<{ nombre: string; logo_clave: string | null }>(
    `select nombre, logo_clave from institucion`,
  );
  const fila = rows[0];
  let logo: Uint8Array | null = null;
  if (fila?.logo_clave && /\.(png|jpe?g)$/.test(fila.logo_clave) && mediosConfigurados())
    logo = await firmador()
      .descarga(fila.logo_clave, config.medios.maxBytes)
      .catch(() => null);
  return { nombre: fila?.nombre ?? "", logo };
}

export const rutasReportes = new OpenAPIHono<Entorno>()
  // ---------------------------------------------------------------- en pantalla (RF-45 a RF-47)
  .openapi(
    createRoute({
      method: "get",
      path: "/inventario",
      tags: ["reportes"],
      summary: "Inventario general o de una colección, con título, fecha, filtros, total y detalle (RF-45)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { query: FiltroReporte },
      responses: {
        200: { description: "Reporte", ...json(ReporteInventario) },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const f = c.req.valid("query");
      const a = await alcance(f.coleccionId, c.var.principal);
      return c.json(await inventario(a, f.pagina, f.tamano, c.var.principal), 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/incompletas",
      tags: ["reportes"],
      summary: "Piezas con campos obligatorios faltantes y la completitud por colección (RF-47)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { query: FiltroReporte },
      responses: {
        200: { description: "Reporte", ...json(ReporteIncompletas) },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const f = c.req.valid("query");
      const a = await alcance(f.coleccionId, c.var.principal);
      return c.json(await incompletas(a, f.pagina, f.tamano, c.var.principal), 200);
    },
  )
  // ---------------------------------------------------------------- archivos (RF-48, RF-49)
  .openapi(
    createRoute({
      method: "get",
      path: "/{tipo}/archivo",
      tags: ["reportes"],
      summary: "Descarga un reporte en Excel o PDF, con título, fecha, filtros y totales (RF-48)",
      middleware: [requierePermiso("consulta", "exportar")] as const,
      request: { params: z.object({ tipo: z.enum(TIPOS_REPORTE) }), query: DescargaReporte },
      responses: {
        200: { description: "Archivo", content: { ...archivo(TIPO.xlsx), ...archivo(TIPO.pdf) } },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const { tipo } = c.req.valid("param");
      const { formato, coleccionId } = c.req.valid("query");
      const doc = await documento(tipo, coleccionId, c.var.principal);
      const nombre = `${TITULOS_REPORTE[tipo]} ${hoy()}.${formato}`;
      if (formato === "pdf") {
        const inst = await institucion();
        return descargar(c, await aPdf(doc, inst.nombre, inst.logo), TIPO.pdf, nombre);
      }
      return descargar(c, aExcel(doc), TIPO.xlsx, nombre);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/busqueda",
      tags: ["reportes"],
      summary: "Exporta a Excel los resultados de una búsqueda, con los mismos filtros, todas las páginas (RF-48)",
      middleware: [requierePermiso("consulta", "exportar")] as const,
      request: { query: FiltrosPiezas },
      responses: { 200: { description: "Archivo", content: archivo(TIPO.xlsx) }, ...respuestasDeError(400, 401, 403) },
    }),
    async (c) => {
      const { pagina: _p, tamano: _t, ...f } = c.req.valid("query");
      const { condiciones, params } = await condicionesDeBusqueda(f, c.var.principal);
      const columnas = await columnasCompletas(c.var.principal, f.estado === "bajas");
      const filas: string[][] = [];
      for await (const bloque of piezasCompletas(condiciones, params))
        filas.push(...bloque.map((p) => columnas.map((col) => col.valor(p))));
      return descargar(
        c,
        tablaAExcel(
          columnas.map((col) => col.titulo),
          filas,
        ),
        TIPO.xlsx,
        `Búsqueda ${hoy()}.xlsx`,
      );
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/catalogo",
      tags: ["reportes"],
      summary: "Exporta todo el catálogo, con todos sus campos y las piezas dadas de baja, en CSV o Excel (RF-49)",
      middleware: [requierePermiso("configuracion", "exportar")] as const,
      request: { query: DescargaCatalogo },
      responses: {
        200: { description: "Archivo", content: { ...archivo(TIPO.csv), ...archivo(TIPO.xlsx) } },
        ...respuestasDeError(400, 401, 403),
      },
    }),
    async (c) => {
      const { formato } = c.req.valid("query");
      // Las bajas solo salen para quien puede verlas en la búsqueda y en la ficha (RF-13).
      const conBajas = c.var.principal.permisos.has("piezas:aprobar");
      const columnas = await columnasCompletas(c.var.principal, conBajas);
      const titulos = columnas.map((col) => col.titulo);
      async function* filas() {
        for await (const bloque of piezasCompletas([conBajas ? "true" : "p.baja_en is null"], []))
          yield bloque.map((p) => columnas.map((col) => col.valor(p)));
      }
      const nombre = `Catálogo completo ${hoy()}.${formato}`;
      if (formato === "csv") return descargarPorPartes(c, aCsv(titulos, filas()), TIPO.csv, nombre);
      const todas: string[][] = [];
      for await (const bloque of filas()) todas.push(...bloque);
      return descargar(c, tablaAExcel(titulos, todas), TIPO.xlsx, nombre);
    },
  )
  // Al final: «/{por}» atraparía «/incompletas», «/busqueda» y «/catalogo».
  .openapi(
    createRoute({
      method: "get",
      path: "/{por}",
      tags: ["reportes"],
      summary: "Piezas agrupadas por estado o por ubicación, con el subtotal de cada grupo (RF-46)",
      middleware: [requierePermiso("consulta", "ver")] as const,
      request: { params: z.object({ por: z.enum(["estados", "ubicaciones"]) }), query: FiltroReporte },
      responses: {
        200: { description: "Reporte", ...json(ReporteAgrupado) },
        ...respuestasDeError(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const { por } = c.req.valid("param");
      const a = await alcance(c.req.valid("query").coleccionId, c.var.principal);
      return c.json(await agrupado(por, a, c.var.principal), 200);
    },
  );
