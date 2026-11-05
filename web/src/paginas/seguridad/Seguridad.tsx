// Seguridad: usuarios (RF-51, RF-53), roles con sus permisos y su visibilidad (RF-52, RF-57) y la auditoría (RNF-11).
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  ["usuarios", "Usuarios"],
  ["roles", "Roles"],
  ["auditoria", "Auditoría"],
] as const;

export function Seguridad() {
  const { puede } = useSesion();
  if (!puede("seguridad:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver la seguridad.</AlertDescription>
      </Alert>
    );

  return <Secciones titulo="Seguridad" secciones={SECCIONES} />;
}
