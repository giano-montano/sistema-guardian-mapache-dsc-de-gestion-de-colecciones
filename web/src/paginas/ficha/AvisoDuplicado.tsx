// Aviso de posible duplicado (EI-05): al registrar una pieza, mientras se escribe la denominación, avisa si ya hay piezas
// parecidas, antes de crear una repetida. Es solo un aviso: nunca impide guardar ni cambia las reglas de los identificadores.
// Se consulta cuando la persona deja de escribir (600 ms) y con al menos 8 caracteres, no por cada tecla. Sin IA, sin
// permiso, con una falla o sin resultados, no se dibuja nada.
//
// Guía web aplicada: los enlaces que abren otra pestaña lo dicen en su texto (accesible, para no desorientar), con
// `rel="noopener noreferrer"`; el aviso va en una región `status` cortés que se anuncia una vez por consulta.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { type UseFormReturn, useWatch } from "react-hook-form";
import { Link } from "react-router";
import type { DatosFicha } from "@/componentes/CamposFicha";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const PAUSA_MS = 600;
const MINIMO_CARACTERES = 8;
/**
 * Parecido mínimo para avisar. Medido con bge-m3 real y la semilla sintética: una denominación escrita contra el texto
 * completo de piezas existentes puntúa 0.61 a 0.77 si ya hay una igual o parecida, y 0.34 a 0.52 si no hay nada.
 * El margen es justo: se recalibra con datos reales cuando el museo los autorice (D-01).
 */
const MINIMO = "0.58";
const MAXIMO_AVISADAS = 3;

export function AvisoDuplicado({ form }: { form: UseFormReturn<DatosFicha> }) {
  const { sesion, puede } = useSesion();
  // Defensivo: un `reset` o un `setValue` sin denominación no debe tumbar la pantalla de registro (RNF-16).
  const escrito = (useWatch({ control: form.control, name: "denominacion" }) ?? "").trim();
  // Lo que se consulta es lo escrito cuando la persona hizo una pausa.
  const [quieto, setQuieto] = useState("");
  useEffect(() => {
    const espera = setTimeout(() => setQuieto(escrito), PAUSA_MS);
    return () => clearTimeout(espera);
  }, [escrito]);

  const activa = Boolean(sesion?.ia) && puede("consulta:ver") && quieto.length >= MINIMO_CARACTERES;
  const parecidas = useQuery({
    queryKey: ["posible-duplicado", quieto],
    queryFn: () =>
      leer(api.ia.busqueda.$get({ query: { q: quieto, limite: String(MAXIMO_AVISADAS), minimo: MINIMO } })),
    enabled: activa,
    retry: false,
    staleTime: 60_000,
  });

  // Si lo escrito ya cambió, el resultado anterior no corresponde: no se muestra hasta la siguiente pausa.
  const items = activa && quieto === escrito ? (parecidas.data?.items ?? []) : [];
  return (
    <>
      {/* Región de estado fuera del flujo visual (sr-only): existe siempre para que se anuncie, pero no ocupa espacio. */}
      <p role="status" className="sr-only">
        {items.length > 0
          ? `Ya hay ${items.length} ${items.length === 1 ? "pieza parecida" : "piezas parecidas"}.`
          : ""}
      </p>
      {items.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <Sparkles className="size-4 shrink-0" aria-hidden />
          <span>Ya hay piezas parecidas:</span>
          {items.map((p) => (
            <Link
              key={p.id}
              to={`/piezas/${p.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-2"
            >
              {p.denominacion}
              <span className="sr-only"> (se abre en una pestaña nueva)</span>
            </Link>
          ))}
        </p>
      )}
    </>
  );
}
