// Piezas parecidas (EI-02): las más cercanas en significado a la pieza que se mira. Es parte de la ficha, no una pantalla
// aparte, y se comporta como si no existiera cuando no sirve: sin IA, sin permiso, con una falla o sin resultados no
// dibuja nada ni muestra errores. Usa el vector que la pieza ya tiene; si falta, pide indexarla (EI-03) y consulta una vez más.
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

// Las piezas cuyo indexado ya se pidió desde esta pestaña (con la versión que se vio): abrir la ficha otra vez no
// repite la llamada al proveedor, aunque haya fallado. Se recupera al guardar la pieza (otra versión) o con el botón
// de Configuración. Es estado de la pestaña del navegador, no de la API.
const indexadasDesdeAqui = new Set<string>();

export function PiezasParecidas({ piezaId, modificadoEn }: { piezaId: number; modificadoEn: string }) {
  const { sesion, puede } = useSesion();
  const activa = Boolean(sesion?.ia) && puede("consulta:ver");
  const param = { id: String(piezaId) };
  // Editar la pieza cambia su texto: la clave lleva `modificadoEn` para volver a consultar con el vector nuevo.
  const parecidas = useQuery({
    queryKey: ["parecidas", piezaId, modificadoEn],
    queryFn: async () => {
      const consultar = () => leer(api.ia.piezas[":id"].parecidas.$get({ param, query: {} }));
      const primera = await consultar();
      const intento = `${piezaId}:${modificadoEn}`;
      if (!primera.pendiente || !puede("piezas:editar") || indexadasDesdeAqui.has(intento)) return primera;
      indexadasDesdeAqui.add(intento);
      await api.ia.piezas[":id"].indice.$post({ param }).catch(() => undefined);
      return consultar();
    },
    enabled: activa,
    retry: false,
    staleTime: 60_000,
  });

  const items = parecidas.data?.items ?? [];
  if (!activa || !items.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          <Sparkles className="size-4 text-muted-foreground" aria-hidden /> Piezas parecidas
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <ul className="space-y-2">
          {items.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              {p.miniatura ? (
                <img src={p.miniatura} alt="" className="size-10 shrink-0 rounded bg-muted object-cover" />
              ) : (
                <div className="size-10 shrink-0 rounded bg-muted" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <Link to={`/piezas/${p.id}`} className="block truncate font-medium hover:underline">
                  {p.denominacion}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {Math.round(p.similitud * 100)} % de parecido ·{" "}
                  <Link to={`/piezas/comparar?a=${piezaId}&b=${p.id}`} className="underline">
                    Comparar
                  </Link>
                </p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Sugeridas por la IA según el significado de la ficha.</p>
      </CardContent>
    </Card>
  );
}
