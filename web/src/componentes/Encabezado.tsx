// La cabecera de una pantalla: su título, una o dos líneas que dicen para qué sirve (RNF-02: personal con distintos
// niveles de alfabetización digital) y, si hace falta, «¿Cómo funciona?» con los pasos y el recorrido de la pantalla.
import { type ReactNode, useId, useState } from "react";
import { ChevronDown, CircleHelp, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type PasoRecorrido, iniciarRecorrido } from "@/lib/recorrido";
import { cn } from "@/lib/utils";

export function Encabezado({
  titulo,
  descripcion,
  acciones,
  pasos,
  recorrido,
  nivel = 1,
  className,
}: {
  titulo: ReactNode;
  /** Para qué sirve la pantalla, en las palabras del museo. */
  descripcion?: ReactNode;
  acciones?: ReactNode;
  /** Cómo se usa, paso a paso: el orden importa, por eso van numerados. */
  pasos?: readonly ReactNode[];
  /** Un recorrido que señala las partes de esta pantalla. */
  recorrido?: readonly PasoRecorrido[];
  nivel?: 1 | 2;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const idAyuda = useId();
  const Titulo = nivel === 1 ? "h1" : "h2";

  return (
    <header className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <Titulo
            className={cn("font-heading font-semibold text-balance", nivel === 1 ? "text-2xl" : "text-lg")}
            data-recorrido="titulo"
          >
            {titulo}
          </Titulo>
          {descripcion && <p className="max-w-[72ch] text-sm text-pretty text-muted-foreground">{descripcion}</p>}
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </div>
      {(pasos || recorrido) && (
        <div className="flex flex-wrap items-center gap-1">
          {pasos && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={abierto}
              aria-controls={idAyuda}
              className="-ml-2.5 text-muted-foreground"
              onClick={() => setAbierto(!abierto)}
            >
              <CircleHelp data-icon="inline-start" />
              ¿Cómo funciona?
              <ChevronDown
                data-icon="inline-end"
                className={cn("transition-transform duration-200 ease-salida", abierto && "rotate-180")}
              />
            </Button>
          )}
          {recorrido && (
            <Button
              variant="ghost"
              size="sm"
              className={cn("text-muted-foreground", !pasos && "-ml-2.5")}
              onClick={() => void iniciarRecorrido(recorrido)}
            >
              <Route data-icon="inline-start" />
              Ver el recorrido
            </Button>
          )}
        </div>
      )}
      {pasos && (
        <div
          id={idAyuda}
          className={cn(
            "grid transition-[grid-template-rows] duration-250 ease-salida",
            abierto ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="overflow-hidden" inert={!abierto}>
            <ol className="max-w-[72ch] list-decimal space-y-1.5 rounded-lg bg-secondary/60 py-3 pr-4 pl-9 text-sm marker:font-medium marker:text-secondary-foreground">
              {pasos.map((p, i) => (
                <li key={i} className="pl-1 text-pretty">
                  {p}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </header>
  );
}
