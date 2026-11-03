// Reportes (RF-45 a RF-47): inventario, por estado, por ubicación e información incompleta, filtrables por colección,
// con su descarga en Excel o PDF (RF-48). La API quita lo que el rol no ve (RF-57).
import { useState } from "react";
import {
  type ReporteAgrupado,
  type ReporteIncompletas,
  type ReporteInventario,
  TIPOS_REPORTE,
  TITULOS_REPORTE,
} from "@matp/esquemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { z } from "zod";
import { ErrorDe, fecha, useColecciones } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

type Tipo = (typeof TIPOS_REPORTE)[number];
const TAMANO = 50;
type Reporte = z.infer<typeof ReporteInventario> | z.infer<typeof ReporteAgrupado> | z.infer<typeof ReporteIncompletas>;

export function Reportes() {
  const { puede, ve } = useSesion();
  const colecciones = useColecciones();
  const [tipo, setTipo] = useState<Tipo>("inventario");
  const [coleccionId, setColeccionId] = useState("");
  const [pagina, setPagina] = useState(1);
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
  // Los reportes por estado o por ubicación no existen para quien no ve ese campo.
  const tipos = TIPOS_REPORTE.filter((t) =>
    t === "estados" ? ve("estado") : t === "ubicaciones" ? ve("ubicacion") : true,
  );
  const paginado = r && "piezas" in r ? r : null;
  const totalPaginas = paginado ? Math.max(1, Math.ceil(paginado.total / TAMANO)) : 1;

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-semibold">Reportes</h1>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Reporte"
          value={tipo}
          onChange={(e) => {
            setTipo(e.target.value as Tipo);
            setPagina(1);
          }}
        >
          {tipos.map((t) => (
            <NativeSelectOption key={t} value={t}>
              {TITULOS_REPORTE[t]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {ve("coleccion") && (
          <NativeSelect
            aria-label="Colección"
            value={coleccionId}
            onChange={(e) => {
              setColeccionId(e.target.value);
              setPagina(1);
            }}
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
              <a href={descarga("xlsx")}>Descargar Excel</a>
            </Button>
            <Button variant="outline" asChild>
              <a href={descarga("pdf")}>Descargar PDF</a>
            </Button>
          </>
        )}
      </div>

      <ErrorDe error={reporte.error} />
      {r && (
        <div className="space-y-1 text-sm">
          <p className="font-semibold">{r.titulo}</p>
          <p className="text-muted-foreground">
            Generado: {fecha(r.generadoEn)} · Filtros: {r.filtros.join("; ")} · Total: {r.total} piezas
          </p>
        </div>
      )}

      {r && "grupos" in r && (
        <div className="rounded-md border">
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
                  <TableCell className="text-right">{g.total}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {r && "completitud" in r && (
        <div className="rounded-md border">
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
                  <TableCell className="text-right">{c.piezas}</TableCell>
                  <TableCell className="text-right">{c.incompletas}</TableCell>
                  <TableCell className="text-right">{c.porcentaje} %</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {paginado && (
        <>
          <div className="rounded-md border">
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
                      <Link to={`/piezas/${p.id}`} className="hover:underline">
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
              </TableBody>
            </Table>
          </div>
          {totalPaginas > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
                Anterior
              </Button>
              <span>
                Página {pagina} de {totalPaginas}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina >= totalPaginas}
                onClick={() => setPagina(pagina + 1)}
              >
                Siguiente
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
