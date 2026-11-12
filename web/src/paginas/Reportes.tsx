// Reportes (RF-45 a RF-47): inventario, por estado, por ubicación e información incompleta, filtrables por colección,
// con sus cifras, un gráfico y su descarga en Excel o PDF (RF-48). La API quita lo que el rol no ve (RF-57). El reporte,
// la colección y la página van en la URL: se pueden compartir y el botón «atrás» funciona.
import {
  principalesYResto,
  type ReporteAgrupado,
  type ReporteIncompletas,
  type ReporteInventario,
  TIPOS_REPORTE,
  TITULOS_REPORTE,
} from "@matp/esquemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight, FileSpreadsheet, FileText } from "lucide-react";
import { useState } from "react";
import { Encabezado } from "@/componentes/Encabezado";
import { GaleriaPiezas } from "@/componentes/ListaPiezas";
import { cn } from "@/lib/utils";
import { Link, useSearchParams } from "react-router";
import type { z } from "zod";
import { Cifras, GraficoBarras } from "@/componentes/Graficos";
import { CLAVES, ErrorDe, fecha, useColecciones } from "@/componentes/comunes";
import { clasePestana, FILA_PESTANAS } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

type Tipo = (typeof TIPOS_REPORTE)[number];
const TAMANO = 50;
/** Para qué sirve cada reporte, en una línea. */
const PROPOSITO: Record<Tipo, string> = {
  inventario: "La lista completa de las piezas activas, con sus códigos, su colección y su estado.",
  estados: "Cuántas piezas hay en cada estado. Abre un estado para ver cuáles son.",
  ubicaciones: "Cuántas piezas hay en cada lugar. Abre una ubicación para ver cuáles son.",
  incompletas: "Las piezas a las que les falta algún dato obligatorio, y qué dato le falta a cada una.",
};

type Reporte = z.infer<typeof ReporteInventario> | z.infer<typeof ReporteAgrupado> | z.infer<typeof ReporteIncompletas>;

/** El gráfico que corresponde a cada reporte, con los datos que ya trae. */
function graficoDe(tipo: Tipo, r: Reporte) {
  if ("porColeccion" in r && r.porColeccion?.length)
    return {
      titulo: "Piezas por colección",
      descripcion: "Las colecciones con más piezas; el resto, sumado en «Otros».",
      barras: principalesYResto(
        r.porColeccion.map((c) => ({ etiqueta: c.coleccion ?? "(sin colección)", valor: c.total })),
      ),
    };
  if ("grupos" in r)
    return {
      titulo: tipo === "estados" ? "Piezas por estado" : "Piezas por ubicación",
      barras: principalesYResto(
        r.grupos.map((g) => ({
          etiqueta: g.grupo ?? (tipo === "estados" ? "(sin estado)" : "(sin ubicación)"),
          valor: g.total,
        })),
      ),
    };
  if ("completitud" in r)
    return {
      titulo: "Completitud por colección",
      descripcion:
        "La parte de las piezas que tiene todos sus campos obligatorios. Las 12 colecciones con menor completitud.",
      barras: r.completitud
        .map((c) => ({ etiqueta: c.coleccion ?? "(sin colección)", valor: c.porcentaje }))
        .sort((a, b) => a.valor - b.valor)
        .slice(0, 12),
      maximo: 100,
      sufijo: "\u00a0%",
    };
  return null;
}

export function Reportes() {
  const { puede, ve } = useSesion();
  const colecciones = useColecciones();
  const [params, setParams] = useSearchParams();
  // Los reportes por estado o por ubicación no existen para quien no ve ese campo.
  const tipos = TIPOS_REPORTE.filter((t) =>
    t === "estados" ? ve("estado") : t === "ubicaciones" ? ve("ubicacion") : true,
  );
  const pedido = params.get("tipo") as Tipo | null;
  const tipo: Tipo = pedido && tipos.includes(pedido) ? pedido : "inventario";
  const coleccionId = params.get("coleccion") ?? "";
  const pagina = Math.max(1, Number(params.get("pagina")) || 1);
  const cambiar = (cambios: Record<string, string>) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v);
      else nuevos.delete(k);
    }
    setParams(nuevos);
  };
  const filtro = { pagina: String(pagina), tamano: String(TAMANO), ...(coleccionId && { coleccionId }) };

  const reporte = useQuery({
    queryKey: ["reporte", tipo, coleccionId, pagina],
    queryFn: (): Promise<Reporte> =>
      tipo === "inventario"
        ? leer(api.reportes.inventario.$get({ query: filtro }))
        : tipo === "incompletas"
          ? leer(api.reportes.incompletas.$get({ query: filtro }))
          : leer(api.reportes[":por"].$get({ param: { por: tipo }, query: filtro })),
    placeholderData: keepPreviousData,
  });

  if (!puede("consulta:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver los reportes.</AlertDescription>
      </Alert>
    );

  const r = reporte.data;
  const descarga = (formato: "xlsx" | "pdf") =>
    `/api/reportes/${tipo}/archivo?formato=${formato}${coleccionId ? `&coleccionId=${coleccionId}` : ""}`;
  const paginado = r && "piezas" in r ? r : null;
  const totalPaginas = paginado ? Math.max(1, Math.ceil(paginado.total / TAMANO)) : 1;
  const grafico = r ? graficoDe(tipo, r) : null;
  const cifras = r
    ? [
        { etiqueta: "Piezas", valor: r.resumen.piezas },
        { etiqueta: "Incompletas", valor: r.resumen.incompletas, atencion: true },
        ...(r.resumen.sinColeccion !== null
          ? [{ etiqueta: "Sin colección", valor: r.resumen.sinColeccion, atencion: true }]
          : []),
        ...(r.resumen.sinEstado !== null
          ? [{ etiqueta: "Sin estado", valor: r.resumen.sinEstado, atencion: true }]
          : []),
        ...(r.resumen.sinUbicacion !== null
          ? [{ etiqueta: "Sin ubicación", valor: r.resumen.sinUbicacion, atencion: true }]
          : []),
      ]
    : [];

  return (
    <div className="space-y-5">
      <Encabezado
        titulo="Reportes"
        descripcion="Resúmenes del catálogo para revisar o entregar. Elige un reporte, filtra por colección si quieres y descárgalo en Excel o PDF."
        acciones={
          <>
            {ve("coleccion") && (
              <NativeSelect
                aria-label="Colección"
                value={coleccionId}
                onChange={(e) => cambiar({ coleccion: e.target.value, pagina: "" })}
              >
                <NativeSelectOption value="">Todas las colecciones</NativeSelectOption>
                {colecciones.data?.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.ruta}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
            {puede("consulta:exportar") && (
              <>
                <Button variant="outline" asChild>
                  <a href={descarga("xlsx")}>
                    <FileSpreadsheet data-icon="inline-start" /> Descargar Excel
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <a href={descarga("pdf")}>
                    <FileText data-icon="inline-start" /> Descargar PDF
                  </a>
                </Button>
              </>
            )}
          </>
        }
      />

      <nav aria-label="Tipo de reporte" className={FILA_PESTANAS}>
        {tipos.map((t) => (
          <button
            key={t}
            type="button"
            aria-current={t === tipo ? "page" : undefined}
            onClick={() => cambiar({ tipo: t === "inventario" ? "" : t, pagina: "" })}
            className={clasePestana(t === tipo)}
          >
            {TITULOS_REPORTE[t]}
          </button>
        ))}
      </nav>

      <p className="max-w-[72ch] text-sm text-pretty text-muted-foreground">
        {PROPOSITO[tipo]}
        {r && (
          <span className="block text-xs">
            Generado {fecha(r.generadoEn)} · {r.filtros.join("; ")}
          </span>
        )}
      </p>

      <ErrorDe error={reporte.error} />
      {!r && reporte.isPending && <p className="text-sm text-muted-foreground">Cargando el reporte…</p>}
      {r && <Cifras cifras={cifras} />}
      {grafico && <GraficoBarras {...grafico} />}

      {r && "grupos" in r && (
        <section aria-label={tipo === "estados" ? "Piezas de cada estado" : "Piezas de cada ubicación"}>
          <Card className="gap-0 divide-y py-0">
            {r.grupos.map((g) => (
              <Grupo
                key={g.id ?? "sin-dato"}
                por={tipo === "estados" ? "estados" : "ubicaciones"}
                grupo={g}
                coleccionId={coleccionId}
              />
            ))}
            {!r.grupos.length && (
              <p className="p-6 text-center text-sm text-muted-foreground">No hay piezas en este reporte.</p>
            )}
          </Card>
        </section>
      )}

      {r && "completitud" in r && (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colección</TableHead>
                <TableHead className="text-right">Piezas</TableHead>
                <TableHead className="text-right">Incompletas</TableHead>
                <TableHead className="text-right">Completitud</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.completitud.map((c) => (
                <TableRow key={c.coleccion ?? ""}>
                  <TableCell>{c.coleccion ?? <span className="text-muted-foreground">(sin colección)</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.piezas.toLocaleString("es-PE")}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.incompletas.toLocaleString("es-PE")}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.porcentaje} %</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {paginado && (
        <section aria-label="Piezas del reporte" className="space-y-2">
          <h2 className="font-heading text-base font-semibold">
            {"completitud" in paginado ? "Piezas incompletas" : "Piezas"}{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({paginado.total.toLocaleString("es-PE")})
            </span>
          </h2>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Denominación</TableHead>
                  <TableHead>Identificadores</TableHead>
                  <TableHead>Colección</TableHead>
                  <TableHead>{"completitud" in paginado ? "Le falta" : "Estado"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginado.piezas.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Link to={`/piezas/${p.id}`} className="font-medium hover:underline">
                        {p.denominacion}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">{p.identificadores ?? "—"}</TableCell>
                    <TableCell className="text-xs">{p.coleccion ?? "—"}</TableCell>
                    <TableCell className="text-xs">
                      {"faltantes" in p ? (p.faltantes as string[]).join(", ") : (p.estado ?? "—")}
                    </TableCell>
                  </TableRow>
                ))}
                {!paginado.piezas.length && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No hay piezas en este reporte.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
          {totalPaginas > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <Button
                variant="outline"
                size="sm"
                disabled={pagina <= 1}
                onClick={() => cambiar({ pagina: String(pagina - 1) })}
              >
                Anterior
              </Button>
              <span className="tabular-nums">
                Página {pagina} de {totalPaginas}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina >= totalPaginas}
                onClick={() => cambiar({ pagina: String(pagina + 1) })}
              >
                Siguiente
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

const PIEZAS_POR_GRUPO = 12;

/**
 * Un estado o una ubicación del reporte: su total y, al abrirlo, sus piezas con foto (RF-46). Se piden recién al abrir,
 * con la misma búsqueda de Piezas, así que el enlace «ver todas» lleva exactamente a esas piezas.
 */
function Grupo({
  por,
  grupo,
  coleccionId,
}: {
  por: "estados" | "ubicaciones";
  grupo: z.infer<typeof ReporteAgrupado>["grupos"][number];
  coleccionId: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const filtro: Record<string, string> = {
    ...(por === "estados"
      ? grupo.id === null
        ? { sinEstado: "si" }
        : { estadoId: String(grupo.id) }
      : grupo.id === null
        ? { sinUbicacion: "si" }
        : { ubicacionId: String(grupo.id), ubicacionExacta: "si" }),
    ...(coleccionId && { coleccionId }),
  };
  const piezas = useQuery({
    queryKey: [CLAVES.piezas, "grupo-de-reporte", filtro],
    queryFn: () =>
      leer(api.consulta.piezas.$get({ query: { ...filtro, pagina: "1", tamano: String(PIEZAS_POR_GRUPO) } })),
    enabled: abierto,
    // Las URL de las miniaturas vencen a los 5 minutos: se renuevan antes (A-03).
    refetchInterval: 4 * 60_000,
  });
  const nombre = grupo.grupo ?? (por === "estados" ? "Sin estado" : "Sin ubicación");
  const verTodas = `/piezas?${new URLSearchParams(filtro).toString()}`;

  return (
    <div>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto(!abierto)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm transition-colors duration-150 hover:bg-muted/60"
      >
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-salida",
            abierto && "rotate-90",
          )}
        />
        <span className={cn("min-w-0 flex-1 font-medium", grupo.grupo === null && "text-muted-foreground")}>
          {nombre}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {grupo.total.toLocaleString("es-PE")} {grupo.total === 1 ? "pieza" : "piezas"}
        </span>
      </button>
      {abierto && (
        <div className="space-y-3 px-4 pt-1 pb-4">
          <ErrorDe error={piezas.error} />
          {piezas.isPending && <p className="text-sm text-muted-foreground">Cargando las piezas…</p>}
          {piezas.data && (
            <>
              <GaleriaPiezas compacta items={piezas.data.items} vacio="No hay piezas en este grupo." />
              {piezas.data.total > piezas.data.items.length ? (
                <p className="text-sm text-muted-foreground">
                  Se muestran {piezas.data.items.length} de {piezas.data.total.toLocaleString("es-PE")}.{" "}
                  <Link to={verTodas} className="font-medium text-foreground underline underline-offset-2">
                    Ver todas en Piezas
                  </Link>
                </p>
              ) : (
                <p className="text-sm">
                  <Link to={verTodas} className="underline underline-offset-2">
                    Abrir este grupo en Piezas
                  </Link>
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
