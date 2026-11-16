// El índice de la búsqueda por significado (RIA-02): cuántas piezas están al día y el botón para calcular las que faltan.
// Cada llamada trabaja unos segundos; la pantalla vuelve a llamar hasta terminar (nada corre después de responder).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorDe } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const CLAVE = "indice-ia";

export function IndiceIa() {
  const { puede } = useSesion();
  const cliente = useQueryClient();
  const estado = useQuery({ queryKey: [CLAVE], queryFn: () => leer(api.ia.indice.$get()) });
  const actualizar = useMutation({
    mutationFn: async () => {
      // Hasta terminar, o hasta que una llamada no avance (por ejemplo, si otros están editando piezas a la vez).
      for (let antes = Infinity; ;) {
        const e = await leer(api.ia.indice.$post());
        cliente.setQueryData([CLAVE], e);
        if (e.pendientes === 0 || e.pendientes >= antes) return;
        antes = e.pendientes;
      }
    },
  });
  const e = estado.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Índice de IA</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ErrorDe error={estado.error ?? actualizar.error} />
        {e && !e.habilitada && (
          <Alert>
            <AlertDescription>
              La IA no está habilitada. Usarla manda texto de las piezas a Groq y a Cloudflare: con datos reales, lo
              autorizan el museo y el arquitecto (D-01, RNF-18).
            </AlertDescription>
          </Alert>
        )}
        {e && (
          <p>
            {e.indexadas} de {e.piezas} piezas al día · {e.pendientes} pendientes · modelo {e.modelo}
          </p>
        )}
        <p className="text-muted-foreground">
          Cada pieza que se guarda se indexa sola. Este botón es para la primera carga o para recalcular todo cuando
          cambia lo que un rol tiene oculto. El texto que se envía lleva la denominación y los campos de la ficha que
          ningún rol tiene ocultos.
        </p>
        {e?.habilitada && puede("configuracion:editar") && (
          <Button onClick={() => actualizar.mutate()} disabled={actualizar.isPending || e.pendientes === 0}>
            {actualizar.isPending ? "Actualizando…" : "Actualizar el índice"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
