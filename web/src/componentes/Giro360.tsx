// Girar la pieza: una secuencia de fotos tomadas alrededor de ella se recorre arrastrando, como si se la hiciera girar
// con la mano. No hay modelo 3D: son las mismas fotografías de la ficha, en su orden. También gira sola con «Girar» y
// con las flechas del teclado.
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Cada cuánto cambia de foto al girar sola. */
const INTERVALO_MS = 140;

export function Giro360({
  fotos,
  alt,
  className,
}: {
  fotos: { id: number; url: string }[];
  alt: string;
  className?: string;
}) {
  const n = fotos.length;
  const [indice, setIndice] = useState(0);
  const [girando, setGirando] = useState(false);
  const [cargadas, setCargadas] = useState(0);
  const arrastre = useRef<{ x: number; indice: number; ancho: number } | null>(null);
  const actual = ((indice % n) + n) % n;

  useEffect(() => {
    if (!girando) return;
    const reloj = window.setInterval(() => setIndice((i) => i + 1), INTERVALO_MS);
    return () => window.clearInterval(reloj);
  }, [girando]);

  const alPresionar = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setGirando(false);
    arrastre.current = { x: e.clientX, indice, ancho: e.currentTarget.clientWidth };
  };
  const alMover = (e: PointerEvent) => {
    const a = arrastre.current;
    if (!a) return;
    // Cruzar todo el ancho es una vuelta completa.
    setIndice(a.indice - Math.round(((e.clientX - a.x) / a.ancho) * n));
  };
  const alSoltar = () => {
    arrastre.current = null;
  };
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    // Dentro de un visor, las flechas giran la pieza; no pasan a otra foto.
    e.stopPropagation();
    e.preventDefault();
    setGirando(false);
    setIndice((i) => i + (e.key === "ArrowRight" ? 1 : -1));
  };
  const listo = cargadas >= n;

  return (
    <div className={cn("space-y-2", className)}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Girar la pieza: ${alt}`}
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={actual + 1}
        aria-valuetext={`Vista ${actual + 1} de ${n}`}
        onPointerDown={alPresionar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={alSoltar}
        onKeyDown={alTeclear}
        className="relative h-[65vh] cursor-ew-resize touch-none overflow-hidden rounded-md bg-muted outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {/* Todas montadas y solo una visible: al girar no se espera a la red ni parpadea. */}
        {fotos.map((f, i) => (
          <img
            key={f.id}
            src={f.url}
            alt={i === actual ? `${alt}, vista ${i + 1} de ${n}` : ""}
            aria-hidden={i !== actual}
            draggable={false}
            onLoad={() => setCargadas((c) => c + 1)}
            onError={() => setCargadas((c) => c + 1)}
            className={cn("absolute inset-0 size-full object-contain", i !== actual && "invisible")}
          />
        ))}
        {!listo && (
          <p className="absolute inset-x-0 bottom-0 bg-card/90 px-3 py-1.5 text-center text-xs text-muted-foreground">
            Cargando las vistas: {cargadas} de {n}…
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" disabled={!listo} onClick={() => setGirando(!girando)}>
          {girando ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
          {girando ? "Detener" : "Girar"}
        </Button>
        <div aria-hidden className="flex min-w-24 flex-1 gap-0.5">
          {fotos.map((f, i) => (
            <span key={f.id} className={cn("h-1 flex-1 rounded-full bg-border", i === actual && "bg-primary")} />
          ))}
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          Vista {actual + 1} de {n}
        </span>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        Arrastra hacia los lados para girar la pieza. Se usan las fotografías en el orden de la ficha: para una vuelta
        completa, tómalas alrededor de la pieza a pasos iguales y ordénalas.
      </p>
    </div>
  );
}
