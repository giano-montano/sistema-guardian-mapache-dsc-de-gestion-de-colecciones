// Vocabularios (RF-15 a RF-21): tesauros con sus términos, diccionarios cerrados y normalización de valores históricos.
// La importación de tesauros desde archivo (RF-17) llega con `adjuntos`.
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

export function Vocabularios() {
  const { puede } = useSesion();
  const { pathname } = useLocation();
  const secciones = [
    puede("configuracion:ver") && (["tesauros", "Tesauros"] as const),
    puede("configuracion:ver") && (["diccionarios", "Diccionarios"] as const),
    puede("piezas:editar") && (["normalizacion", "Normalizar valores históricos"] as const),
  ].filter((s) => s !== false);

  if (!secciones.length)
    return (
      <Alert>
        <AlertDescription>No tienes permiso para administrar los vocabularios.</AlertDescription>
      </Alert>
    );

  // Sin sección elegida, la primera que el rol puede ver.
  if (pathname === "/vocabularios" || pathname === "/vocabularios/") return <Navigate to={secciones[0]![0]} replace />;

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-semibold">Vocabularios</h1>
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
