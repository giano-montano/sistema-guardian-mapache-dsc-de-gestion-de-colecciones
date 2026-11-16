// «También relacionadas por significado» (EI-01): bajo los resultados de la búsqueda de Piezas, las piezas cercanas en
// significado a lo escrito que la búsqueda normal no encontró. Es parte de la lista, no una pantalla aparte. Se comporta
// como si no existiera cuando no sirve: sin IA, sin permiso, con una falla o sin resultados no dibuja nada ni muestra
// errores, y la lista de siempre no espera por ella.
// No muestra el porcentaje: con consultas escritas, un acierto puede puntuar menos que un error, así que solo cuenta el orden.
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Link } from "react-router";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

/** Lo que se parece menos que esto es ruido: con bge-m3 real, las consultas rondan entre 0.37 y 0.62 (guía de EI-01). */
const MINIMO = "0.35";
/** Cuántas se piden de más, para que al quitar las que ya están en los resultados exactos queden suficientes. */
const PEDIDAS = "15";
const MOSTRADAS = 5;
/** Lo que la API de la lista entiende en la URL pero no es un filtro de la búsqueda por significado. */
const SOLO_DE_LA_LISTA = new Set(["q", "codigo", "texto"]);

export function RelacionadasPorSignificado({
  q,
  filtros,
  campos,
  excluir,
}: {
  q: string;
  filtros: Record<string, string>;
  campos: string[];
  /** Las piezas que ya están en los resultados exactos de la página. */
  excluir: number[];
}) {
  const { sesion, puede } = useSesion();
  // La API recorta antes de validar el mínimo de 3 caracteres: aquí también, para no pedir lo que va a rechazar.
  const texto = q.trim();
  const activa = Boolean(sesion?.ia) && puede("consulta:ver") && texto.length >= 3;
  const relacionadas = useQuery({
    queryKey: ["relacionadas", texto, filtros, campos],
    queryFn: () =>
      leer(
        api.ia.busqueda.$get({
          query: {
            ...Object.fromEntries(Object.entries(filtros).filter(([k]) => !SOLO_DE_LA_LISTA.has(k))),
            ...(campos.length ? { campo: campos } : {}),
            q: texto,
            limite: PEDIDAS,
            minimo: MINIMO,
          },
        }),
      ),
    enabled: activa,
    retry: false,
    staleTime: 60_000,
  });

  const yaEstan = new Set(excluir);
  const items = (relacionadas.data?.items ?? []).filter((p) => !yaEstan.has(p.id)).slice(0, MOSTRADAS);
  if (!activa || !items.length) return null;

  return (
    <section aria-labelledby="relacionadas-titulo" className="space-y-2 rounded-md border bg-card p-4">
      <h2 id="relacionadas-titulo" className="flex items-center gap-1.5 font-heading text-base font-semibold">
        <Sparkles className="size-4 text-muted-foreground" aria-hidden /> También relacionadas por significado
      </h2>
      <ul className="divide-y text-sm">
        {items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
            <Link to={`/piezas/${p.id}`} className="font-medium hover:underline">
              {p.denominacion}
            </Link>
            {p.identificadores && <span className="text-xs text-muted-foreground">{p.identificadores}</span>}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Sugeridas por la IA según el significado de lo que escribiste; pueden no ser lo que buscas.
      </p>
    </section>
  );
}
