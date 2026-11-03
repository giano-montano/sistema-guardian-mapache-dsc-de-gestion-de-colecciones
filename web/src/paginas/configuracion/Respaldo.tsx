// Respaldo del catálogo (RF-49): todas las piezas, también las dadas de baja, con todos sus campos, en un formato
// abierto. Pide `configuracion:exportar`; lo que el rol no ve no sale (RF-57).
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSesion } from "@/lib/sesion";

export function Respaldo() {
  const { puede } = useSesion();
  if (!puede("configuracion:exportar"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para exportar el catálogo completo.</AlertDescription>
      </Alert>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Exportar todo el catálogo</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Todas las piezas (también las dadas de baja, si tu rol puede verlas) con sus identificadores y todos los
          campos de la ficha que tu rol ve. Sirve como respaldo y para llevar los datos a otro sistema. El CSV se abre
          en Excel en español y no tiene límite de tamaño.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <a href="/api/reportes/catalogo?formato=csv">Descargar CSV</a>
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/reportes/catalogo?formato=xlsx">Descargar Excel</a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
