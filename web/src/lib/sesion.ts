// Sesión del usuario. Iniciar y cerrar sesión son de BetterAuth; quién soy y qué puedo hacer viene de /api/sesion.
// Los permisos solo deciden qué se MUESTRA: la API vuelve a verificar cada acción (RNF-08).
import type { Permiso } from "@matp/esquemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createAuthClient } from "better-auth/react";
import { usernameClient } from "better-auth/client/plugins";
import { api, ErrorDeApi, leer } from "./api";

export const authClient = createAuthClient({ basePath: "/api/auth", plugins: [usernameClient()] });

export function useSesion() {
  const consulta = useQuery({
    queryKey: ["sesion"],
    queryFn: async () => {
      try {
        return await leer(api.sesion.$get());
      } catch (e) {
        if (e instanceof ErrorDeApi && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
  const sesion = consulta.data ?? null;
  return {
    ...consulta,
    sesion,
    puede: (permiso: Permiso) => Boolean(sesion?.permisos.includes(permiso)),
    /** Si el rol ve ese campo de la ficha, `fotos` o `documentos` (RF-57). */
    ve: (clave: string) => !sesion?.ocultos.includes(clave),
  };
}

export function useCerrarSesion() {
  const cliente = useQueryClient();
  return async () => {
    await authClient.signOut();
    // «Sin sesión» hace que el marco lleve a /ingresar; lo demás en caché era de este usuario y se descarta.
    cliente.setQueryData(["sesion"], null);
    cliente.removeQueries({ predicate: (q) => q.queryKey[0] !== "sesion" });
  };
}
