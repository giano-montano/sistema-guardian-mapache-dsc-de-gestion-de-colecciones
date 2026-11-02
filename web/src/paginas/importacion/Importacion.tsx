// Importación de piezas desde Excel (RF-28 a RF-39): las cargas con su bitácora y las plantillas de mapeo.
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  ["cargas", "Cargas"],
  ["plantillas", "Plantillas de mapeo"],
] as const;

export function Importacion() {
  const { puede } = useSesion();
  if (!puede("importacion:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver las importaciones.</AlertDescription>
      </Alert>
    );
  return <Secciones titulo="Importación" secciones={SECCIONES} />;
}
