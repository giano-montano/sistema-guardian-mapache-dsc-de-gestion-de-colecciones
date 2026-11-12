// Indicador de un proceso de varios pasos (la importación de un Excel): dónde estoy, qué ya pasó y qué falta. Los pasos
// van numerados porque el orden es la información.
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function Pasos({
  pasos,
  actual,
  etiqueta,
}: {
  pasos: readonly { titulo: string; detalle?: string }[];
  /** Índice del paso en curso. Igual a `pasos.length`: todo terminado. */
  actual: number;
  etiqueta: string;
}) {
  return (
    <ol aria-label={etiqueta} className="grid gap-x-2 gap-y-3 sm:grid-flow-col sm:auto-cols-fr">
      {pasos.map((p, i) => {
        const hecho = i < actual;
        const enCurso = i === actual;
        return (
          <li key={p.titulo} aria-current={enCurso ? "step" : undefined} className="flex gap-2.5 sm:flex-col sm:gap-2">
            <span className="flex items-center gap-2 sm:w-full">
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-200",
                  hecho && "bg-primary text-primary-foreground",
                  enCurso && "bg-card text-primary ring-2 ring-primary",
                  !hecho && !enCurso && "bg-muted text-muted-foreground",
                )}
              >
                {hecho ? <Check className="size-3.5" aria-label="Hecho" /> : i + 1}
              </span>
              {i < pasos.length - 1 && (
                <span
                  aria-hidden
                  className={cn("hidden h-0.5 flex-1 rounded-full sm:block", hecho ? "bg-primary" : "bg-border")}
                />
              )}
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-sm",
                  enCurso ? "font-semibold" : hecho ? "font-medium" : "text-muted-foreground",
                )}
              >
                {p.titulo}
              </span>
              {p.detalle && <span className="block text-xs text-pretty text-muted-foreground">{p.detalle}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
