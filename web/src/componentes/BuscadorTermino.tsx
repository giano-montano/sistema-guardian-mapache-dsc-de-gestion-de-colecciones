// Buscador de términos de un tesauro (RF-19): busca por el término o sus sinónimos y entrega siempre el preferido.
// Lo usan la normalización (RF-21) y, cuando llegue, la ficha de la pieza en los campos de tesauro.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";

export interface TerminoElegido {
  id: number;
  etiqueta: string;
  ruta: string[];
}

interface Props {
  tesauroId: number;
  elegido: TerminoElegido | null;
  onElegir: (termino: TerminoElegido | null) => void;
  /** Incluir los términos inactivos (para administrar; al llenar una ficha no se ofrecen, RF-20). */
  conInactivos?: boolean;
  /** Ids que no se ofrecen, por ejemplo el propio término al elegir su genérico. */
  excluir?: number[];
  etiqueta?: string;
}

export function BuscadorTermino({ tesauroId, elegido, onElegir, conInactivos, excluir = [], etiqueta }: Props) {
  const [texto, setTexto] = useState("");
  const [buscado, setBuscado] = useState("");
  // Espera a que el usuario deje de escribir antes de preguntar a la API.
  useEffect(() => {
    const espera = setTimeout(() => setBuscado(texto.trim()), 250);
    return () => clearTimeout(espera);
  }, [texto]);

  const resultados = useQuery({
    queryKey: ["buscar-termino", tesauroId, buscado, Boolean(conInactivos)],
    queryFn: () =>
      leer(
        api.vocabularios.tesauros[":id"].buscar.$get({
          param: { id: String(tesauroId) },
          query: { q: buscado, soloActivos: conInactivos ? "no" : "si" },
        }),
      ),
    enabled: buscado.length > 0,
  });

  if (elegido)
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{elegido.etiqueta}</span>
        {elegido.ruta.length > 1 && <span className="text-muted-foreground">{elegido.ruta.join(" › ")}</span>}
        <button type="button" className="text-muted-foreground underline" onClick={() => onElegir(null)}>
          Cambiar
        </button>
      </div>
    );

  const opciones = resultados.data?.filter((t) => !excluir.includes(t.id)) ?? [];
  return (
    <div className="space-y-1">
      <Input
        aria-label={etiqueta ?? "Buscar término"}
        placeholder="Escribe el término o un sinónimo"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      {buscado && (
        <ul className="max-h-60 overflow-auto rounded-md border text-sm">
          {resultados.isFetching && !resultados.data && <li className="p-2 text-muted-foreground">Buscando…</li>}
          {resultados.error && <li className="p-2 text-destructive">{resultados.error.message}</li>}
          {resultados.data && !opciones.length && (
            <li className="p-2 text-muted-foreground">Ningún término coincide.</li>
          )}
          {opciones.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="w-full px-2 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  onElegir({ id: t.id, etiqueta: t.etiqueta, ruta: t.ruta });
                  setTexto("");
                }}
              >
                <span className="font-medium">{t.etiqueta}</span>{" "}
                {t.sinonimo && <span className="text-muted-foreground">(sinónimo: {t.sinonimo})</span>}{" "}
                {!t.activo && <Badge variant="outline">Inactivo</Badge>}
                {t.ruta.length > 1 && <span className="block text-xs text-muted-foreground">{t.ruta.join(" › ")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
