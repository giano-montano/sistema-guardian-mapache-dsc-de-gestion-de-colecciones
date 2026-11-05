// Vocabularios (RF-15 a RF-21): tesauros con sus términos, diccionarios cerrados y normalización de valores históricos.
// La importación de tesauros desde archivo (RF-17) llega con `adjuntos`.
import { Navigate, useLocation } from "react-router";
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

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

  return <Secciones titulo="Vocabularios" secciones={secciones} />;
}
