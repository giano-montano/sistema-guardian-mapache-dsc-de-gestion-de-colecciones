// Marco de las pantallas con sesión: cabecera, navegación según permisos y la pantalla actual.
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { CambiarContrasena } from "@/componentes/CambiarContrasena";
import { Button } from "@/components/ui/button";
import { api, leer } from "@/lib/api";
import { useCerrarSesion, useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

export function Marco() {
  const { sesion, isPending, puede } = useSesion();
  const cerrarSesion = useCerrarSesion();
  const ubicacion = useLocation();
  // El logo de la institución (RF-59). Si el bucket no está disponible, la cabecera sigue sin él.
  const logo = useQuery({
    queryKey: ["logo-institucion"],
    queryFn: () => leer(api.adjuntos.institucion.logo.$get()),
    enabled: Boolean(sesion) && puede("consulta:ver"),
    staleTime: 60_000,
    retry: false,
  });

  if (isPending) return <p className="p-8 text-muted-foreground">Cargando…</p>;
  if (!sesion) return <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname }} />;

  const enlace = ({ isActive }: { isActive: boolean }) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm",
      isActive ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link to="/piezas" className="flex items-center gap-2 font-heading font-semibold">
            {logo.data?.url && <img src={logo.data.url} alt="" className="h-7 w-auto" />}
            Colecciones MATP
          </Link>
          <nav className="flex gap-1">
            {puede("consulta:ver") && (
              <NavLink to="/piezas" className={enlace}>
                Piezas
              </NavLink>
            )}
            {puede("colecciones:ver") && (
              <NavLink to="/colecciones" className={enlace}>
                Colecciones
              </NavLink>
            )}
            {puede("consulta:ver") && (
              <NavLink to="/reportes" className={enlace}>
                Reportes
              </NavLink>
            )}
            {puede("importacion:ver") && (
              <NavLink to="/importacion" className={enlace}>
                Importación
              </NavLink>
            )}
            {puede("seguridad:ver") && (
              <NavLink to="/seguridad" className={enlace}>
                Seguridad
              </NavLink>
            )}
            {(puede("configuracion:ver") || puede("piezas:editar")) && (
              <NavLink to="/vocabularios" className={enlace}>
                Vocabularios
              </NavLink>
            )}
            {puede("configuracion:ver") && (
              <NavLink to="/configuracion" className={enlace}>
                Configuración
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="text-muted-foreground">
              {sesion.usuario.nombre}
              {sesion.rol && ` · ${sesion.rol}`}
            </span>
            <CambiarContrasena />
            <Button variant="outline" size="sm" onClick={() => void cerrarSesion()}>
              Cerrar sesión
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
