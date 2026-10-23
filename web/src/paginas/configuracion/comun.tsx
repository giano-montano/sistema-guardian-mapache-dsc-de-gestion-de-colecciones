// Piezas que comparten las pantallas de configuración.
import type { InputHTMLAttributes, ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api, leer } from "@/lib/api";

/** Claves de caché de las consultas de configuración, para invalidarlas después de guardar. */
export const CLAVES = {
  campos: "campos",
  tipos: "tipos-identificador",
  tiposConReglas: "tipos-identificador-reglas",
  regimenes: "regimenes",
  reglasImportacion: "reglas-importacion",
  institucion: "institucion",
} as const;

export const useRegimenes = () =>
  useQuery({ queryKey: [CLAVES.regimenes], queryFn: () => leer(api.configuracion.regimenes.$get()) });

export const useTiposConReglas = () =>
  useQuery({
    queryKey: [CLAVES.tiposConReglas],
    queryFn: () => leer(api.configuracion["tipos-identificador"].reglas.$get()),
  });

/** Casilla de verificación con su etiqueta, clicable en todo el texto. */
export function Casilla({ children, ...props }: InputHTMLAttributes<HTMLInputElement> & { children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" {...props} />
      {children}
    </label>
  );
}

export function ErrorDe({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{error.message}</AlertDescription>
    </Alert>
  );
}

/** Después de guardar: refresca las consultas afectadas y avisa. */
export function useAlGuardar(...claves: string[]) {
  const cliente = useQueryClient();
  return async (mensaje = "Cambios guardados") => {
    await Promise.all(claves.map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
    toast.success(mensaje);
  };
}
