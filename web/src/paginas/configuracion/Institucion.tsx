// Datos de la institución (RF-59): aparecen en la interfaz, los reportes y los PDF. El logo es un archivo del bucket:
// lo sube el navegador directo con una URL prefirmada (A-03) y la API de `adjuntos` lo registra.
import { zodResolver } from "@hookform/resolvers/zod";
import { Institucion as EsquemaInstitucion, TIPOS_LOGO } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { subirAlBucket } from "@/lib/subir";
import { CLAVES, ErrorDe, useAlGuardar } from "@/componentes/comunes";

type Datos = z.output<typeof EsquemaInstitucion>;

const CAMPOS: [keyof Datos, string][] = [
  ["nombre", "Nombre"],
  ["sigla", "Sigla"],
  ["propietarioLegal", "Propietario legal de las piezas"],
  ["direccion", "Dirección"],
  ["telefono", "Teléfono"],
  ["correo", "Correo"],
  ["web", "Página web"],
];

export function Institucion() {
  const institucion = useQuery({
    queryKey: [CLAVES.institucion],
    queryFn: () => leer(api.configuracion.institucion.$get()),
  });
  if (institucion.error) return <ErrorDe error={institucion.error} />;
  if (!institucion.data) return <p className="text-muted-foreground">Cargando…</p>;
  return (
    <div className="space-y-4">
      <LogoInstitucion />
      <FormularioInstitucion actual={institucion.data} />
    </div>
  );
}

const CLAVE_LOGO = "logo-institucion";

function LogoInstitucion() {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar(CLAVE_LOGO);
  const logo = useQuery({
    queryKey: [CLAVE_LOGO],
    queryFn: () => leer(api.adjuntos.institucion.logo.$get()),
    staleTime: 60_000, // la URL vence en minutos; se pide de nuevo al volver a la pantalla
  });
  const subir = useMutation({
    mutationFn: async (archivo: File) => {
      const firmada = await leer(
        api.adjuntos.institucion.logo.subida.$post({
          json: { tipoContenido: archivo.type as (typeof TIPOS_LOGO)[number], bytes: archivo.size },
        }),
      );
      await subirAlBucket(firmada, archivo);
      await leer(api.adjuntos.institucion.logo.$put({ json: { clave: firmada.clave } }));
    },
    onSuccess: () => alGuardar("Logo actualizado"),
  });

  return (
    <Card className="max-w-2xl">
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="flex size-24 items-center justify-center rounded-md border bg-muted/40">
          {logo.data?.url ? (
            <img src={logo.data.url} alt="Logo de la institución" className="max-h-20 max-w-20 object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">Sin logo</span>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Logo</p>
          <p className="text-xs text-muted-foreground">PNG, JPEG o WebP. Aparece en la interfaz y en los reportes.</p>
          <ErrorDe error={logo.error ?? subir.error} />
          {puede("configuracion:editar") && (
            <Button variant="outline" size="sm" asChild disabled={subir.isPending}>
              <label className="cursor-pointer">
                {subir.isPending ? "Subiendo…" : logo.data?.url ? "Cambiar el logo" : "Subir el logo"}
                <input
                  type="file"
                  accept={TIPOS_LOGO.join(",")}
                  className="sr-only"
                  onChange={(e) => {
                    const archivo = e.target.files?.[0];
                    e.target.value = "";
                    if (archivo) subir.mutate(archivo);
                  }}
                />
              </label>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function FormularioInstitucion({ actual }: { actual: Datos }) {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar(CLAVES.institucion);
  const form = useForm<z.input<typeof EsquemaInstitucion>, unknown, Datos>({
    resolver: zodResolver(EsquemaInstitucion),
    values: actual,
  });
  const guardar = useMutation({
    mutationFn: (datos: Datos) => leer(api.configuracion.institucion.$put({ json: datos })),
    onSuccess: () => alGuardar("Datos de la institución guardados"),
  });
  const errores = form.formState.errors;
  const soloLectura = !puede("configuracion:editar");

  return (
    <Card className="max-w-2xl">
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <fieldset disabled={soloLectura}>
            <FieldGroup>
              <ErrorDe error={guardar.error} />
              {CAMPOS.map(([clave, etiqueta]) => (
                <Field key={clave} data-invalid={Boolean(errores[clave])}>
                  <FieldLabel htmlFor={`institucion-${clave}`}>{etiqueta}</FieldLabel>
                  <Input id={`institucion-${clave}`} {...form.register(clave)} />
                  <FieldError errors={[errores[clave]]} />
                </Field>
              ))}
              {!soloLectura && (
                <div>
                  <Button type="submit" disabled={guardar.isPending || !form.formState.isDirty}>
                    Guardar
                  </Button>
                </div>
              )}
            </FieldGroup>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}
