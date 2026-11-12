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
    puede("configuracion:ver") &&
      ([
        "tesauros",
        "Tesauros",
        "Palabras ordenadas de lo general a lo específico, con sus otros nombres. Por ejemplo, los materiales o las técnicas.",
      ] as const),
    puede("configuracion:ver") &&
      ([
        "diccionarios",
        "Diccionarios",
        "Listas cortas y fijas de las que se elige un solo valor, como el estado de la pieza o su estado de conservación.",
      ] as const),
    puede("piezas:editar") &&
      ([
        "normalizacion",
        "Normalizar valores históricos",
        "Textos antiguos que llegaron escritos de distintas formas. Aquí se asigna cada uno a su término del tesauro, sin perder el texto original.",
      ] as const),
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
    <Secciones
      titulo="Vocabularios"
      descripcion="Las listas de palabras que el museo acepta al llenar una ficha. Con ellas todos escriben igual y las piezas se encuentran al buscar."
      secciones={secciones}
    />
  );
}
