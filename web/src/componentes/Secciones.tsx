// Pantalla con secciones: título y propósito, pestañas de navegación (una ruta hija por sección), una línea que dice para
// qué sirve la sección abierta y la sección actual.
import type { ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { Encabezado } from "@/componentes/Encabezado";
import { cn } from "@/lib/utils";

/** La fila de pestañas: una sola línea que se desplaza si no cabe (no se parte en dos filas). */
export const FILA_PESTANAS =
  "flex gap-x-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)] [scrollbar-width:thin]";

/** Una pestaña: la activa se subraya con el color de acción. */
export const clasePestana = (activa: boolean) =>
  cn(
    "shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors duration-150",
    activa
      ? "border-primary font-medium text-foreground"
      : "border-transparent text-muted-foreground hover:border-input hover:text-foreground",
  );

/** Una sección: su ruta hija, su nombre y, si se quiere, para qué sirve. */
export type Seccion = readonly [ruta: string, nombre: string, proposito?: string];

export function Secciones({
  titulo,
  descripcion,
  secciones,
}: {
  titulo: string;
  descripcion?: ReactNode;
  secciones: readonly Seccion[];
}) {
  const { pathname } = useLocation();
  const abierta = secciones.find(([ruta]) => pathname.split("/").includes(ruta));
  return (
    <div className="space-y-4">
      <Encabezado titulo={titulo} descripcion={descripcion} />
      <nav aria-label={titulo} className={FILA_PESTANAS} data-recorrido="pestanas">
        {secciones.map(([ruta, nombre]) => (
          <NavLink key={ruta} to={ruta} className={({ isActive }) => clasePestana(isActive)}>
            {nombre}
          </NavLink>
        ))}
      </nav>
      {abierta?.[2] && <p className="max-w-[72ch] text-sm text-pretty text-muted-foreground">{abierta[2]}</p>}
      <Outlet />
    </div>
  );
}
