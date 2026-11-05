// Tipos que comparten todos los componentes. La SPA importa `AppType` para tener las rutas tipadas (hono/client).
import type { Permiso } from "@matp/esquemas";

/** Quién hace el request y qué puede hacer. Lo arma `http` con `acceso` en cada request (D-16, RNF-08). */
export interface Principal {
  usuarioId: string;
  nombre: string;
  usuario: string;
  rol: string | null;
  permisos: ReadonlySet<Permiso>;
  /** Lo que el rol no ve (RF-57): claves de campos de la ficha, `fotos` o `documentos`. */
  ocultos: ReadonlySet<string>;
}

/**
 * Variables del request. Todo estado por request vive aquí, nunca en variables de módulo: en la gratuita, una
 * instancia atiende varios requests a la vez (Fluid compute) y se mezclarían.
 */
export interface Entorno {
  Variables: { principal: Principal };
}

export type { AppType } from "./app";
