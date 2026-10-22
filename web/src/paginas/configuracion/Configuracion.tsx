// Configuración del sistema (RF-54 a RF-56, RF-58, RF-59): una pantalla por tema, con su navegación.
// La visibilidad de campos por rol (RF-57) es de `acceso` y llega con ese componente.
import { NavLink, Outlet } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

const SECCIONES = [
  ["campos", "Campos de la ficha"],
  ["identificadores", "Tipos de identificador"],
  ["tenencia", "Regímenes de tenencia"],
  ["importacion", "Reglas de importación"],
  ["institucion", "Institución"],
] as const;

export function Configuracion() {
  const { puede } = useSesion();
  if (!puede("configuracion:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver la configuración.</AlertDescription>
      </Alert>
    );

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-semibold">Configuración</h1>
      <nav className="flex flex-wrap gap-1 border-b pb-2">
        {SECCIONES.map(([ruta, nombre]) => (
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
