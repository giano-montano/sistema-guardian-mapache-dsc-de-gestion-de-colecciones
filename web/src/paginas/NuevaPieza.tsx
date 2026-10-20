// Registro de una pieza con sus identificadores (RF-01, RF-03). El formulario usa el MISMO esquema de zod que
// valida la API (@matp/esquemas), así que los mensajes coinciden. Si la API rechaza algo (un código repetido),
// su mensaje se muestra tal cual.
import { zodResolver } from "@hookform/resolvers/zod";
import { PiezaNueva } from "@matp/esquemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";

type Datos = z.input<typeof PiezaNueva>;

export function NuevaPieza() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const tipos = useQuery({
    queryKey: ["tipos-identificador"],
    queryFn: () => leer(api.configuracion["tipos-identificador"].$get()),
  });
  const form = useForm<Datos, unknown, z.output<typeof PiezaNueva>>({
    resolver: zodResolver(PiezaNueva),
    defaultValues: { denominacion: "", descripcion: "", identificadores: [{ tipoId: 0, valor: "" }] },
  });
  const identificadores = useFieldArray({ control: form.control, name: "identificadores" });
  const crear = useMutation({
    mutationFn: (datos: z.output<typeof PiezaNueva>) => leer(api.piezas.$post({ json: datos })),
    onSuccess: async ({ id }) => {
      await cliente.invalidateQueries({ queryKey: ["piezas"] });
      toast.success("Pieza registrada");
      void navegar(`/piezas/${id}`);
    },
  });
  const errores = form.formState.errors;

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Nueva pieza</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => crear.mutate(d))(e)} noValidate>
          <FieldGroup>
            {crear.error && (
              <Alert variant="destructive">
                <AlertDescription>{crear.error.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={Boolean(errores.denominacion)}>
              <FieldLabel htmlFor="denominacion">Denominación</FieldLabel>
              <Input id="denominacion" {...form.register("denominacion")} />
              <FieldError errors={[errores.denominacion]} />
            </Field>
            <Field data-invalid={Boolean(errores.descripcion)}>
              <FieldLabel htmlFor="descripcion">Descripción</FieldLabel>
              <Textarea id="descripcion" rows={4} {...form.register("descripcion")} />
              <FieldError errors={[errores.descripcion]} />
            </Field>

            <FieldSet>
              <FieldLegend variant="label">Identificadores</FieldLegend>
              {identificadores.fields.map((campo, i) => (
                <div key={campo.id} className="flex flex-wrap items-start gap-2">
                  <Field className="w-56" data-invalid={Boolean(errores.identificadores?.[i]?.tipoId)}>
                    <NativeSelect
                      aria-label="Tipo de identificador"
                      {...form.register(`identificadores.${i}.tipoId`, { valueAsNumber: true })}
                    >
                      <NativeSelectOption value={0}>Tipo…</NativeSelectOption>
                      {tipos.data?.map((t) => (
                        <NativeSelectOption key={t.id} value={t.id}>
                          {t.nombre}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldError errors={[errores.identificadores?.[i]?.tipoId]} />
                  </Field>
                  <Field className="flex-1" data-invalid={Boolean(errores.identificadores?.[i]?.valor)}>
                    <Input aria-label="Código" placeholder="I-00123" {...form.register(`identificadores.${i}.valor`)} />
                    <FieldError errors={[errores.identificadores?.[i]?.valor]} />
                  </Field>
                  <Button type="button" variant="ghost" onClick={() => identificadores.remove(i)}>
                    Quitar
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => identificadores.append({ tipoId: 0, valor: "" })}
                >
                  Agregar identificador
                </Button>
              </div>
            </FieldSet>

            <div className="flex gap-2">
              <Button type="submit" disabled={crear.isPending}>
                {crear.isPending ? "Guardando…" : "Registrar pieza"}
              </Button>
              <Button variant="ghost" asChild>
                <Link to="/piezas">Cancelar</Link>
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
