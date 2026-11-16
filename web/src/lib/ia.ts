// La IA integrada en el trabajo (EI-03): al guardar una pieza se pide indexarla para la búsqueda por significado. Va en
// segundo plano y en silencio: no cambia el resultado de guardar y, si la IA está apagada o falla, nadie lo nota.
import { api } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

export function useIndexarPieza() {
  const { sesion, puede } = useSesion();
  const activa = Boolean(sesion?.ia) && puede("piezas:editar");
  return (piezaId: number) => {
    if (!activa) return;
    void api.ia.piezas[":id"].indice.$post({ param: { id: String(piezaId) } }).catch(() => undefined);
  };
}
