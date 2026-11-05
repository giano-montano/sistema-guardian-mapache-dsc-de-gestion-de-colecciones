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
import { FileSpreadsheet, FileText } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import type { z } from "zod";
import { Cifras, GraficoBarras } from "@/componentes/Graficos";
import { ErrorDe, fecha, useColecciones } from "@/componentes/comunes";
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-heading text-2xl font-semibold">Reportes</h1>
          {r && (
            <p className="text-sm text-muted-foreground">
              Generado {fecha(r.generadoEn)} · {r.filtros.join("; ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </div>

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

      <ErrorDe error={reporte.error} />
      {!r && reporte.isPending && <p className="text-sm text-muted-foreground">Cargando el reporte…</p>}
      {r && <Cifras cifras={cifras} />}
      {grafico && <GraficoBarras {...grafico} />}

      {r && "grupos" in r && (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tipo === "estados" ? "Estado" : "Ubicación"}</TableHead>
                <TableHead className="text-right">Piezas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.grupos.map((g) => (
                <TableRow key={g.grupo ?? ""}>
                  <TableCell>{g.grupo ?? <span className="text-muted-foreground">(sin dato)</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{g.total.toLocaleString("es-PE")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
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
