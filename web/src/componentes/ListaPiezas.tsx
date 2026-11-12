// Cómo se muestran las piezas de un listado: en tabla o en galería, con su imagen principal, y el paginador. Lo comparten
// la búsqueda y las listas de trabajo.
import type { ReactNode } from "react";
import { ETIQUETAS_REVISION, type ListadoPiezas } from "@matp/esquemas";
import { ImageOff } from "lucide-react";
import { Link } from "react-router";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type PiezaDeLista = z.infer<typeof ListadoPiezas>["items"][number];

function Foto({ pieza, className, rotulo }: { pieza: PiezaDeLista; className?: string; rotulo?: boolean }) {
  return pieza.miniatura ? (
    <img src={pieza.miniatura} alt="" loading="lazy" className={cn("rounded-md bg-muted object-cover", className)} />
  ) : (
    <span
      aria-hidden
      className={cn(
        "grid place-content-center justify-items-center gap-1.5 rounded-md bg-muted text-xs text-muted-foreground [&_svg]:size-4",
        className,
      )}
    >
      <ImageOff />
      {rotulo && "Sin fotografía"}
    </span>
  );
}

function Marcas({ pieza }: { pieza: PiezaDeLista }) {
  return (
    <span className="flex flex-wrap gap-1">
      {pieza.estado && <Badge variant="secondary">{pieza.estado}</Badge>}
      {pieza.incompleta && <Badge variant="atencion">Incompleta</Badge>}
      {pieza.revision && <Badge variant="outline">Curación: {ETIQUETAS_REVISION[pieza.revision].toLowerCase()}</Badge>}
      {pieza.bajaEn && <Badge variant="destructive">Dada de baja</Badge>}
    </span>
  );
}

const codigos = (p: PiezaDeLista) => p.identificadores.map((i) => i.valor).join(" · ");

export function TablaPiezas({
  items,
  accion,
  vacio,
}: {
  items: PiezaDeLista[];
  /** Una acción por fila, por ejemplo avanzar la curación. */
  accion?: (pieza: PiezaDeLista) => ReactNode;
  vacio: ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">
              <span className="sr-only">Foto</span>
            </TableHead>
            <TableHead>Denominación</TableHead>
            <TableHead>Identificadores</TableHead>
            <TableHead className="hidden lg:table-cell">Colección y ubicación</TableHead>
            <TableHead>Estado</TableHead>
            {accion && (
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                <Link to={`/piezas/${p.id}`} tabIndex={-1} aria-hidden>
                  <Foto pieza={p} className="size-10" />
                </Link>
              </TableCell>
              <TableCell className="whitespace-normal">
                <Link to={`/piezas/${p.id}`} className="font-medium hover:underline">
                  {p.denominacion}
                </Link>
              </TableCell>
              <TableCell className="whitespace-normal">
                {p.identificadores.map((i) => (
                  <Badge key={`${i.tipo}-${i.valor}`} variant="outline" title={i.tipo} className="mr-1">
                    {i.valor}
                  </Badge>
                ))}
              </TableCell>
              <TableCell className="hidden text-xs whitespace-normal text-muted-foreground lg:table-cell">
                {p.coleccion && <span className="block">{p.coleccion}</span>}
                {p.ubicacion && <span className="block">{p.ubicacion}</span>}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Marcas pieza={p} />
              </TableCell>
              {accion && <TableCell className="text-right whitespace-nowrap">{accion(p)}</TableCell>}
            </TableRow>
          ))}
          {!items.length && (
            <TableRow>
              <TableCell colSpan={accion ? 6 : 5} className="py-10 text-center whitespace-normal text-muted-foreground">
                {vacio}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Las piezas como tarjetas con su imagen principal grande: en el museo una pieza se reconoce primero por cómo se ve.
 * `compacta`: tarjetas más chicas, para mostrar unas pocas dentro de otra pantalla (los grupos de un reporte).
 */
export function GaleriaPiezas({
  items,
  vacio,
  compacta = false,
}: {
  items: PiezaDeLista[];
  vacio: ReactNode;
  compacta?: boolean;
}) {
  if (!items.length)
    return <div className="rounded-lg border bg-card py-10 text-center text-muted-foreground">{vacio}</div>;
  return (
    <ul
      className={cn(
        "grid gap-3",
        compacta
          ? "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]"
          : "grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]",
      )}
    >
      {items.map((p) => (
        <li key={p.id}>
          <Link
            to={`/piezas/${p.id}`}
            viewTransition
            className="group block h-full overflow-hidden rounded-lg border bg-card transition-[box-shadow,border-color] duration-200 ease-salida hover:border-input hover:shadow-[0_8px_20px_-8px_rgb(0_0_0/0.18)] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="block overflow-hidden bg-muted">
              <Foto
                pieza={p}
                rotulo={!compacta}
                className={cn(
                  "w-full rounded-none transition-transform duration-300 ease-salida group-hover:scale-[1.03] [&_svg]:size-7",
                  compacta ? "aspect-square" : "aspect-[4/3]",
                )}
              />
            </span>
            <span className={cn("block space-y-1", compacta ? "p-2" : "p-3")}>
              <span className={cn("line-clamp-2 block font-medium", compacta ? "text-xs" : "text-sm")}>
                {p.denominacion}
              </span>
              {codigos(p) && <span className="block truncate text-xs text-muted-foreground">{codigos(p)}</span>}
              {!compacta && <Marcas pieza={p} />}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Paginador({
  pagina,
  total,
  tamano,
  actualizando,
  irA,
}: {
  pagina: number;
  total: number;
  tamano: number;
  actualizando?: boolean;
  irA: (pagina: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(total / tamano));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>
        {total.toLocaleString("es-PE")} {total === 1 ? "pieza" : "piezas"}
        {actualizando && " · actualizando…"}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => irA(pagina - 1)}>
          Anterior
        </Button>
        <span>
          Página {pagina} de {totalPaginas}
        </span>
        <Button variant="outline" size="sm" disabled={pagina >= totalPaginas} onClick={() => irA(pagina + 1)}>
          Siguiente
        </Button>
      </div>
    </div>
  );
}
