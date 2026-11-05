// Componente `consulta`: la visibilidad de campos por rol (RF-57, RNF-08) en la ficha. Lo que el rol no ve llega en
// `principal.ocultos` (lo arma `acceso`). Los campos configurables se quitan en el SQL; los del sistema, aquí. La
// búsqueda rechaza los filtros por campos ocultos (`servicio.ts`, `filtros.ts`).
import type { FichaPieza } from "@matp/esquemas";
import type { z } from "zod";

type Ficha = z.infer<typeof FichaPieza>;

/** Quita de la ficha los campos del sistema ocultos y los faltantes que nombrarían un campo oculto. */
export function ocultarEnFicha(ficha: Ficha, ocultos: ReadonlySet<string>): Ficha {
  if (!ocultos.size) return ficha;
  const f = { ...ficha, faltantes: ficha.faltantes.filter((x) => !ocultos.has(x.clave)) };
  if (ocultos.has("identificadores")) f.identificadores = [];
  if (ocultos.has("coleccion")) f.coleccion = null;
  if (ocultos.has("regimen_tenencia")) Object.assign(f, { regimen: null, condicionesUso: null });
  if (ocultos.has("estado")) Object.assign(f, { estado: null, historialEstado: [] });
  if (ocultos.has("ubicacion")) Object.assign(f, { ubicacion: null, historialUbicacion: [] });
  if (ocultos.has("datos_origen")) f.origen = [];
  return f;
}
