// El historial de cambios de la pieza (RNF-11), sin lo que el rol no ve (RF-57), como una línea de tiempo: lo más
// reciente arriba, agrupado por día. Lo ve quien tiene `piezas:aprobar`.
import { type ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, FileUp, Pencil, Plus, RotateCcw, Tags } from "lucide-react";
import { Cambios, OPERACIONES, type Registro } from "@/componentes/Auditoria";
import { CLAVES, ErrorDe } from "@/componentes/comunes";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { cn } from "@/lib/utils";

const VISIBLES = 8;

const ICONOS: Record<string, ReactNode> = {
  crear: <Plus />,
  editar: <Pencil />,
  baja: <Archive />,
  restaurar: <RotateCcw />,
  importar: <FileUp />,
  normalizar: <Tags />,
  corregir: <Tags />,
};

const dia = new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "long", year: "numeric" });
const hora = new Intl.DateTimeFormat("es-PE", { hour: "numeric", minute: "2-digit" });

/** Los registros, del más reciente al más antiguo, juntos por día. */
function porDia(registros: Registro[]) {
  const dias: { dia: string; registros: Registro[] }[] = [];
  for (const r of registros) {
    const d = dia.format(new Date(r.fecha));
    const ultimo = dias.at(-1);
    if (ultimo?.dia === d) ultimo.registros.push(r);
    else dias.push({ dia: d, registros: [r] });
  }
  return dias;
}

export function Historial({ piezaId }: { piezaId: number }) {
  const [todos, setTodos] = useState(false);
  const historial = useQuery({
    // Con la clave de la pieza: cada cambio en la ficha lo refresca.
    queryKey: [CLAVES.pieza, String(piezaId), "historial"],
    queryFn: () => leer(api.auditoria.piezas[":id"].$get({ param: { id: String(piezaId) } })),
  });
  const registros = historial.data ?? [];
  const dias = porDia(todos ? registros : registros.slice(0, VISIBLES));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Historial de cambios</CardTitle>
        <p className="text-sm text-muted-foreground">
          Todo lo que le pasó a esta pieza en el sistema, de lo más reciente a lo más antiguo.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <ErrorDe error={historial.error} />
        {historial.data && !registros.length && (
          <p className="text-sm text-muted-foreground">Todavía no hay cambios registrados.</p>
        )}
        {dias.map((d) => (
          <section key={d.dia} aria-label={d.dia}>
            <h3 className="mb-3 text-xs font-medium text-muted-foreground">{d.dia}</h3>
            <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-3.5 before:w-px before:bg-border">
              {d.registros.map((r) => (
                <li key={r.id} className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                  <span
                    aria-hidden
                    className={cn(
                      "z-10 grid size-7 place-items-center rounded-full border bg-card text-muted-foreground [&_svg]:size-3.5",
                      r.operacion === "crear" && "border-primary bg-primary text-primary-foreground",
                      r.operacion === "baja" && "border-destructive text-destructive",
                    )}
                  >
                    {ICONOS[r.operacion] ?? <Pencil />}
                  </span>
                  <div className="min-w-0 space-y-1.5 pt-0.5">
                    <p className="text-sm">
                      <span className="font-medium">{OPERACIONES[r.operacion] ?? r.operacion}</span>{" "}
                      <span className="text-muted-foreground">
                        · {r.usuario ?? "Sistema"} · {hora.format(new Date(r.fecha))}
                      </span>
                    </p>
                    {r.motivo && <p className="text-sm">Motivo: {r.motivo}</p>}
                    <Cambios registro={r} />
                  </div>
                </li>
              ))}
            </ol>
          </section>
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
