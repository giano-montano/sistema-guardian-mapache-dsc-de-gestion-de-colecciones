// Componente `consulta`: la visibilidad de campos por rol (RF-57, RNF-08), en un solo punto para la búsqueda y la ficha.
//
// PROTOTIPO DE ARQUITECTURA: la visibilidad la configura `acceso`, que todavía no la tiene. Hasta entonces, cada rol
// ve todos los campos. Cuando llegue, `camposOcultos` la lee y la búsqueda y la ficha ya la aplican: los campos
// configurables en el SQL, los del sistema con `ocultarEnFicha` y con el rechazo de sus filtros. Faltan las fotos y los
// documentos (guía §4), que sirve `adjuntos`.
import type { FichaPieza } from "@matp/esquemas";
import type { z } from "zod";
import type { Principal } from "../http/tipos";

/** Las claves de los campos de la ficha que el rol del usuario no puede ver. */
export function camposOcultos(_principal: Principal): ReadonlySet<string> {
  return new Set();
}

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
  return f;
}
