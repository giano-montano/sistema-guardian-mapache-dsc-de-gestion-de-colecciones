// Piezas que comparten las pantallas de piezas, configuración y vocabularios.
import type { InputHTMLAttributes, ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api, ErrorDeApi, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

/** Claves de caché de las consultas de configuración y vocabularios, para invalidarlas después de guardar. */
export const CLAVES = {
  campos: "campos",
  tipos: "tipos-identificador",
  tiposConReglas: "tipos-identificador-reglas",
  regimenes: "regimenes",
  reglasImportacion: "reglas-importacion",
  institucion: "institucion",
  tesauros: "tesauros",
  terminos: "terminos",
  diccionarios: "diccionarios",
  normalizacion: "normalizacion",
  colecciones: "colecciones",
  ubicaciones: "ubicaciones",
  /** La ficha de una pieza (con su id) y los listados de piezas. */
  pieza: "pieza",
  piezas: "piezas",
} as const;

export const useCampos = () =>
  useQuery({ queryKey: [CLAVES.campos], queryFn: () => leer(api.configuracion.campos.$get()) });

export const useTesauros = () =>
  useQuery({ queryKey: [CLAVES.tesauros], queryFn: () => leer(api.vocabularios.tesauros.$get()) });

export const useDiccionarios = () =>
  useQuery({ queryKey: [CLAVES.diccionarios], queryFn: () => leer(api.vocabularios.diccionarios.$get()) });

export const useColecciones = () =>
  useQuery({ queryKey: [CLAVES.colecciones], queryFn: () => leer(api.colecciones.$get()) });

export const useUbicaciones = () =>
  useQuery({ queryKey: [CLAVES.ubicaciones], queryFn: () => leer(api.ubicaciones.$get()) });

/** El estado del catálogo: Inicio, los contadores del menú y las listas de trabajo. Se refresca con los listados. */
export function useResumen() {
  const { puede } = useSesion();
  return useQuery({
    queryKey: [CLAVES.piezas, "resumen"],
    queryFn: () => leer(api.consulta.resumen.$get()),
    enabled: puede("consulta:ver"),
    staleTime: 30_000,
  });
}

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

/** Marca en el formulario los campos que la API rechazó (RF-12): `detalles` trae la ruta del campo y el mensaje. */
export function marcarErrores<T extends FieldValues>(error: Error, setError: UseFormSetError<T>) {
  if (!(error instanceof ErrorDeApi)) return;
  for (const d of error.detalles) setError(d.campo as Path<T>, { message: d.mensaje });
}

export const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short" });
