// Seguridad: usuarios (RF-51, RF-53), roles con sus permisos y su visibilidad (RF-52, RF-57) y la auditoría (RNF-11).
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  ["usuarios", "Usuarios", "Las personas que usan el sistema y el rol de cada una."],
  ["roles", "Roles", "Qué puede ver y hacer cada rol, y qué datos de la ficha no se le muestran."],
  ["auditoria", "Auditoría", "El registro de todos los cambios: quién lo hizo, cuándo y qué valor había antes."],
] as const;

export function Seguridad() {
  const { puede } = useSesion();
  if (!puede("seguridad:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver la seguridad.</AlertDescription>
      </Alert>
    );

  return (
    <Secciones
      titulo="Usuarios, roles y auditoría"
      descripcion="Quién entra al sistema, qué puede hacer y qué cambios hizo."
      secciones={SECCIONES}
    />
  );
}
