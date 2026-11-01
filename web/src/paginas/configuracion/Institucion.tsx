// Datos de la institución (RF-59): aparecen en la interfaz, los reportes y los PDF.
// El logo llega con el componente `adjuntos`, porque es un archivo del bucket.
import { zodResolver } from "@hookform/resolvers/zod";
import { Institucion as EsquemaInstitucion } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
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
  return <FormularioInstitucion actual={institucion.data} />;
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
