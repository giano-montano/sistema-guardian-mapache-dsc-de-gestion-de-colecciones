// Cargar un Excel (RF-28) y la bitácora de cargas (RF-39). El archivo va directo al bucket con una URL prefirmada;
// la API lo lee y crea el lote, que después se mapea y se revisa en su propia pantalla.
import { useState } from "react";
import { ESTADOS_LOTE, TIPOS_EXCEL } from "@matp/esquemas";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { ErrorDe, fecha } from "@/componentes/comunes";
import { Pasos } from "@/componentes/Pasos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { subirAlBucket } from "@/lib/subir";

export const CLAVE_LOTES = "lotes-importacion";
const TAMANO = 20;

export const ETIQUETA_ESTADO: Record<(typeof ESTADOS_LOTE)[number], string> = {
  mapeo: "Por mapear",
  listo: "Por aprobar",
  aplicando: "Aplicándose",
  aplicado: "Aplicado",
  cancelado: "Cancelado",
};

const TIPO_POR_EXTENSION: Record<string, (typeof TIPOS_EXCEL)[number]> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
};

export function Cargas() {
  const { puede } = useSesion();
  const [pagina, setPagina] = useState(1);
  const lotes = useQuery({
    queryKey: [CLAVE_LOTES, pagina],
    queryFn: () => leer(api.importacion.lotes.$get({ query: { pagina: String(pagina), tamano: String(TAMANO) } })),
    placeholderData: keepPreviousData,
  });
  const totalPaginas = lotes.data ? Math.max(1, Math.ceil(lotes.data.total / TAMANO)) : 1;

  return (
    <div className="space-y-4">
      {puede("importacion:crear") && <NuevaCarga />}
      <ErrorDe error={lotes.error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Archivo</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Filas</TableHead>
              <TableHead>Cargado por</TableHead>
              <TableHead>Aprobado por</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lotes.data?.items.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <Link to={`/importacion/lotes/${l.id}`} className="font-medium hover:underline">
                    {l.nombreArchivo}
                  </Link>
                  {l.plantilla && <span className="block text-xs text-muted-foreground">Plantilla: {l.plantilla}</span>}
                </TableCell>
                <TableCell>
                  <Badge variant={l.estado === "aplicado" ? "secondary" : "outline"}>{ETIQUETA_ESTADO[l.estado]}</Badge>
                  {l.pendientes > 0 && <span className="block text-xs">{l.pendientes} por decidir</span>}
                </TableCell>
                <TableCell className="text-sm">
                  {l.total}
                  {Object.entries(l.conteos)
                    .filter(([k]) => k.startsWith("resultado_"))
                    .map(([k, n]) => (
                      <span key={k} className="block text-xs text-muted-foreground">
                        {k.replace("resultado_", "")}: {n}
                      </span>
                    ))}
                </TableCell>
                <TableCell className="text-sm">
                  {l.creadoPor}
                  <span className="block text-xs text-muted-foreground">{fecha(l.creadoEn)}</span>
                </TableCell>
                <TableCell className="text-sm">
                  {l.aprobadoPor ?? "—"}
                  {l.aprobadoEn && <span className="block text-xs text-muted-foreground">{fecha(l.aprobadoEn)}</span>}
                </TableCell>
              </TableRow>
            ))}
            {lotes.data?.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  Todavía no hay cargas. La primera que subas aparecerá aquí con su estado.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {lotes.data && totalPaginas > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </Button>
          <span>
            Página {pagina} de {totalPaginas}
          </span>
          <Button variant="outline" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina(pagina + 1)}>
            Siguiente
          </Button>
        </div>
      )}
    </div>
  );
}

/** El camino de una carga, del archivo al catálogo (RF-28 a RF-36). Lo muestran esta pantalla y la de cada carga. */
export const PASOS_CARGA = [
  { titulo: "Subir el Excel", detalle: "El archivo se lee, pero el catálogo no cambia." },
  { titulo: "Relacionar columnas", detalle: "Dices qué columna es qué dato de la ficha." },
  { titulo: "Revisar las filas", detalle: "Ves qué se crearía o cambiaría y decides los duplicados." },
  { titulo: "Aprobar", detalle: "Recién aquí las piezas entran al catálogo." },
] as const;

function NuevaCarga() {
  const [archivo, setArchivo] = useState<File | null>(null);
  const navegar = useNavigate();
  const cargar = useMutation({
    mutationFn: async (excel: File) => {
      const tipoContenido = TIPO_POR_EXTENSION[excel.name.split(".").pop()?.toLowerCase() ?? ""];
      if (!tipoContenido) throw new Error("Elige un archivo Excel (.xlsx o .xls)");
      const firmada = await leer(api.importacion.subida.$post({ json: { tipoContenido, bytes: excel.size } }));
      await subirAlBucket(firmada, excel);
      return leer(api.importacion.lotes.$post({ json: { clave: firmada.clave, nombreArchivo: excel.name } }));
    },
    onSuccess: ({ id }) => void navegar(`/importacion/lotes/${id}`),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Nueva carga</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="max-w-[72ch] text-sm text-pretty text-muted-foreground">
          Sube el inventario en Excel, con los títulos de las columnas en la primera fila. Subirlo no cambia nada
          todavía: la carga sigue estos pasos.
        </p>
        <Pasos etiqueta="Pasos de una carga" actual={0} pasos={PASOS_CARGA} />
        <ErrorDe error={cargar.error} />
        <div className="flex flex-wrap gap-2">
          <Input
            type="file"
            accept=".xlsx,.xls"
            aria-label="Archivo Excel"
            className="max-w-sm"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
          />
          <Button disabled={!archivo || cargar.isPending} onClick={() => archivo && cargar.mutate(archivo)}>
            {cargar.isPending ? "Leyendo el archivo…" : "Cargar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
