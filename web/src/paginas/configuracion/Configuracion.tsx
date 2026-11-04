// Configuración del sistema (RF-24, RF-54 a RF-56, RF-58, RF-59): una pantalla por tema, con su navegación.
// La visibilidad de campos por rol (RF-57) es de `acceso`: se configura en Seguridad › Roles.
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  ["campos", "Campos de la ficha"],
  ["identificadores", "Tipos de identificador"],
  ["tenencia", "Regímenes de tenencia"],
  ["ubicaciones", "Ubicaciones"],
  ["importacion", "Reglas de importación"],
  ["institucion", "Institución"],
  ["respaldo", "Respaldo"],
  ["ia", "Índice de IA"],
] as const;

export function Configuracion() {
  const { puede } = useSesion();
  if (!puede("configuracion:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver la configuración.</AlertDescription>
      </Alert>
    );

  return <Secciones titulo="Configuración" secciones={SECCIONES} />;
}
