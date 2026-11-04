// Pantalla con secciones: título, pestañas de navegación (una ruta hija por sección) y la sección actual.
import { NavLink, Outlet } from "react-router";
import { cn } from "@/lib/utils";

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
      <nav className="flex flex-wrap gap-1 border-b pb-2">
        {secciones.map(([ruta, nombre]) => (
          <NavLink
            key={ruta}
            to={ruta}
            className={({ isActive }) =>
              cn(
                "rounded-md px-3 py-1.5 text-sm",
                isActive ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
              )
            }
          >
            {nombre}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
