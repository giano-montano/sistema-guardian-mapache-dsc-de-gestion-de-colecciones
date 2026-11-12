// Una fotografía que se puede acercar para ver el detalle de la pieza: rueda del ratón o los botones para acercar,
// arrastrar para moverse, doble clic para acercar o volver. En pantallas táctiles se arrastra con el dedo.
import { type PointerEvent, type WheelEvent, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAXIMO = 6;

interface Vista {
  escala: number;
  x: number;
  y: number;
}
const INICIAL: Vista = { escala: 1, x: 0, y: 0 };

export function VisorFoto({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const marco = useRef<HTMLDivElement>(null);
  const [vista, setVista] = useState(INICIAL);
  const arrastre = useRef<{ x: number; y: number; id: number } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);

  /** No deja que la foto se salga del marco: como mucho, su borde llega al borde. */
  const acotar = (v: Vista): Vista => {
    const m = marco.current;
    if (!m || v.escala <= 1) return INICIAL;
    const limiteX = (m.clientWidth * (v.escala - 1)) / 2;
    const limiteY = (m.clientHeight * (v.escala - 1)) / 2;
    return {
      escala: v.escala,
      x: Math.max(-limiteX, Math.min(limiteX, v.x)),
      y: Math.max(-limiteY, Math.min(limiteY, v.y)),
    };
  };
  /** Acerca o aleja manteniendo fijo el punto bajo el cursor (o el centro, con los botones). */
  const escalar = (factor: number, punto?: { x: number; y: number }) =>
    setVista((v) => {
      const escala = Math.max(1, Math.min(MAXIMO, v.escala * factor));
      const m = marco.current;
      if (!m || !punto) return acotar({ ...v, escala });
      const caja = m.getBoundingClientRect();
      const dx = punto.x - caja.left - caja.width / 2;
      const dy = punto.y - caja.top - caja.height / 2;
      const proporcion = escala / v.escala;
      return acotar({ escala, x: dx - (dx - v.x) * proporcion, y: dy - (dy - v.y) * proporcion });
    });

  const alGirar = (e: WheelEvent) => escalar(e.deltaY < 0 ? 1.2 : 1 / 1.2, { x: e.clientX, y: e.clientY });
  const alPresionar = (e: PointerEvent<HTMLDivElement>) => {
    if (vista.escala === 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { x: e.clientX - vista.x, y: e.clientY - vista.y, id: e.pointerId };
    setArrastrando(true);
  };
  const alMover = (e: PointerEvent) => {
    const a = arrastre.current;
    if (!a || a.id !== e.pointerId) return;
    setVista((v) => acotar({ ...v, x: e.clientX - a.x, y: e.clientY - a.y }));
  };
  const alSoltar = () => {
    arrastre.current = null;
    setArrastrando(false);
  };
  const acercada = vista.escala > 1;

  return (
    <div className={cn("relative", className)}>
      <div
        ref={marco}
        onWheel={alGirar}
        onPointerDown={alPresionar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={alSoltar}
        onDoubleClick={(e) => (acercada ? setVista(INICIAL) : escalar(2.5, { x: e.clientX, y: e.clientY }))}
        className={cn(
          "h-[70vh] touch-none overflow-hidden overscroll-contain rounded-md bg-muted select-none",
          acercada ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className={cn(
            "size-full object-contain",
            // Al arrastrar, la foto sigue al dedo sin retraso; al acercar con botones o doble clic, se desliza.
            !arrastrando && "transition-transform duration-200 ease-salida",
          )}
          style={{ transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.escala})` }}
        />
      </div>
      <div className="absolute right-2 bottom-2 flex gap-1 rounded-lg border bg-card p-0.5 shadow-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Alejar"
          disabled={!acercada}
          onClick={() => escalar(1 / 1.5)}
        >
          <ZoomOut />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Acercar"
          disabled={vista.escala >= MAXIMO}
          onClick={() => escalar(1.5)}
        >
          <ZoomIn />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Ver la foto completa"
          disabled={!acercada}
          onClick={() => setVista(INICIAL)}
        >
          <Maximize />
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {acercada
          ? `Ampliada ${vista.escala.toFixed(1).replace(".", ",")}×. Arrastra para moverte; doble clic para volver.`
          : "Gira la rueda o haz doble clic para acercar y ver el detalle."}
      </p>
    </div>
  );
}
