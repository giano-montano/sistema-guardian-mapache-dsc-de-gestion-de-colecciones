// Importación de piezas desde Excel (RF-28 a RF-39): las cargas con su bitácora y las plantillas de mapeo.
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  ["cargas", "Cargas"],
  [
    "plantillas",
    "Plantillas de columnas",
    "Una plantilla recuerda qué columna del Excel va a qué dato de la ficha, para no repetirlo en cada carga.",
  ],
] as const;

export function Importacion() {
  const { puede } = useSesion();
  if (!puede("importacion:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver las importaciones.</AlertDescription>
      </Alert>
    );
  return (
    <Secciones
      titulo="Importación"
      descripcion="Registra muchas piezas a la vez desde un Excel. Nada cambia en el catálogo hasta que alguien aprueba la carga."
      secciones={SECCIONES}
    />
  );
}
