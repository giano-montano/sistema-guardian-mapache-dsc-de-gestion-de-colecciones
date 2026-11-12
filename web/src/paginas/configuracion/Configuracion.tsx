// Configuración del sistema (RF-24, RF-54 a RF-56, RF-58, RF-59): una pantalla por tema, con su navegación.
// La visibilidad de campos por rol (RF-57) es de `acceso`: se configura en Seguridad › Roles.
import { Secciones } from "@/componentes/Secciones";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSesion } from "@/lib/sesion";

const SECCIONES = [
  [
    "campos",
    "Campos de la ficha",
    "Qué datos tiene la ficha de una pieza, cuáles son obligatorios y de qué lista se eligen.",
  ],
  [
    "identificadores",
    "Tipos de identificador",
    "Los códigos que puede llevar una pieza, como el código I, y las reglas de cada uno.",
  ],
  [
    "tenencia",
    "Regímenes de tenencia",
    "A qué título tiene el museo cada pieza (propiedad, comodato o préstamo) y qué códigos admite cada caso.",
  ],
  ["ubicaciones", "Ubicaciones", "Los lugares donde puede estar una pieza: sedes, salas, depósitos y muebles."],
  [
    "importacion",
    "Reglas de importación",
    "Quién aprueba una carga de Excel y cuándo dos piezas se consideran posibles duplicados.",
  ],
  [
    "institucion",
    "Institución",
    "El nombre, los datos y el logo del museo que aparecen en la pantalla y en los reportes.",
  ],
  ["respaldo", "Respaldo", "Descarga todo el catálogo en un archivo."],
  ["ia", "Índice de IA", "Prepara las piezas para la búsqueda por significado."],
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
    <Secciones
      titulo="Configuración"
      descripcion="Lo que el museo puede ajustar por su cuenta, sin pedir cambios al equipo técnico."
      secciones={SECCIONES}
    />
  );
}
