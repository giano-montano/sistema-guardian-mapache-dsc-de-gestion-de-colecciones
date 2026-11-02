// Componente `consulta`: la visibilidad de campos por rol (RF-57, RNF-08), en un solo punto para la búsqueda y la ficha.
//
// PROTOTIPO DE ARQUITECTURA: la visibilidad la configura `acceso`, que todavía no la tiene. Hasta entonces, cada rol
// ve todos los campos. Cuando llegue, esta función la lee y la búsqueda y la ficha ya la aplican.
import type { Principal } from "../http/tipos";

/** Las claves de los campos de la ficha que el rol del usuario no puede ver. */
export function camposOcultos(_principal: Principal): ReadonlySet<string> {
  return new Set();
}
