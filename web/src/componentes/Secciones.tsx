// Pantalla con secciones: título, pestañas de navegación (una ruta hija por sección) y la sección actual.
import { NavLink, Outlet } from "react-router";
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

export function Secciones({
  titulo,
  secciones,
}: {
  titulo: string;
  secciones: readonly (readonly [string, string])[];
}) {
  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-semibold">{titulo}</h1>
      <nav aria-label={titulo} className={FILA_PESTANAS}>
        {secciones.map(([ruta, nombre]) => (
          <NavLink key={ruta} to={ruta} className={({ isActive }) => clasePestana(isActive)}>
            {nombre}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
