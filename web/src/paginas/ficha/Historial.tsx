// El historial de cambios de la pieza (RNF-11), sin lo que el rol no ve (RF-57). Lo ve quien tiene `piezas:aprobar`.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Cambios, Operacion } from "@/componentes/Auditoria";
import { CLAVES, ErrorDe } from "@/componentes/comunes";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";

const VISIBLES = 5;

export function Historial({ piezaId }: { piezaId: number }) {
  const [todos, setTodos] = useState(false);
  const historial = useQuery({
    // Con la clave de la pieza: cada cambio en la ficha lo refresca.
    queryKey: [CLAVES.pieza, String(piezaId), "historial"],
    queryFn: () => leer(api.auditoria.piezas[":id"].$get({ param: { id: String(piezaId) } })),
  });
  const registros = historial.data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Historial de cambios</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <ErrorDe error={historial.error} />
        {(todos ? registros : registros.slice(0, VISIBLES)).map((r) => (
          <div key={r.id} className="space-y-1 border-b pb-2 last:border-0">
            <Operacion registro={r} />
            <Cambios registro={r} />
          </div>
        ))}
        {registros.length > VISIBLES && (
          <Button variant="ghost" size="sm" onClick={() => setTodos(!todos)}>
            {todos ? "Ver menos" : `Ver los ${registros.length} cambios`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
