// Reglas de importación (RF-58): si una carga necesita aprobación, quién la aprueba y con qué criterios se marcan los
// posibles duplicados. La siguiente carga aplica lo que se guarde aquí.
import { zodResolver } from "@hookform/resolvers/zod";
import { ReglasImportacion as Reglas } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { Casilla, ErrorDe, useAlGuardar } from "./comun";

type Datos = z.output<typeof Reglas>;

export function ReglasImportacion() {
  const reglas = useQuery({
    queryKey: ["reglas-importacion"],
    queryFn: () => leer(api.configuracion["reglas-importacion"].$get()),
  });
  const campos = useQuery({ queryKey: ["campos"], queryFn: () => leer(api.configuracion.campos.$get()) });
  if (reglas.error) return <ErrorDe error={reglas.error} />;
  if (!reglas.data || !campos.data) return <p className="text-muted-foreground">Cargando…</p>;
  return <FormularioReglas reglas={reglas.data} campos={campos.data.filter((c) => c.activo)} />;
}

function FormularioReglas({ reglas, campos }: { reglas: Datos; campos: { clave: string; etiqueta: string }[] }) {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar("reglas-importacion");
  const form = useForm<z.input<typeof Reglas>, unknown, Datos>({ resolver: zodResolver(Reglas), values: reglas });
  const criterios = useFieldArray({ control: form.control, name: "criteriosDuplicado" });
  const guardar = useMutation({
    mutationFn: (datos: Datos) => leer(api.configuracion["reglas-importacion"].$put({ json: datos })),
    onSuccess: () => alGuardar("Reglas de importación guardadas"),
  });
  const valores = useWatch({ control: form.control, name: "criteriosDuplicado" });
  const errores = form.formState.errors;
  const soloLectura = !puede("configuracion:editar");

  return (
    <Card className="max-w-3xl">
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <fieldset disabled={soloLectura}>
            <FieldGroup>
              <ErrorDe error={guardar.error} />
              <Casilla {...form.register("requiereAprobacion")}>
                Los lotes necesitan aprobación antes de cambiar el catálogo
              </Casilla>
              <Field>
                <FieldLabel htmlFor="permiso">Quién aprueba</FieldLabel>
                <NativeSelect id="permiso" {...form.register("permisoAprobacion")}>
                  <NativeSelectOption value="importacion:aprobar">Quien puede aprobar importaciones</NativeSelectOption>
                  <NativeSelectOption value="piezas:aprobar">Quien puede aprobar cambios de piezas</NativeSelectOption>
                </NativeSelect>
              </Field>

              <FieldSet>
                <FieldLegend variant="label">Criterios de posible duplicado</FieldLegend>
                <FieldDescription>
                  Una fila se marca como posible duplicado si cumple cualquiera de estos criterios. Sin criterios, solo
                  se reconcilia por los identificadores.
                </FieldDescription>
                {criterios.fields.map((criterio, i) => (
                  <div key={criterio.id} className="space-y-2 rounded-md border p-3">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {campos.map((c) => (
                        <Casilla key={c.clave} value={c.clave} {...form.register(`criteriosDuplicado.${i}.campos`)}>
                          {c.etiqueta}
                        </Casilla>
                      ))}
                    </div>
                    <FieldError errors={[errores.criteriosDuplicado?.[i]?.campos]} />
                    <div className="flex flex-wrap items-start gap-2">
                      <NativeSelect
                        aria-label="Comparación"
                        {...form.register(`criteriosDuplicado.${i}.comparacion`, {
                          onChange: (e: { target: { value: string } }) =>
                            form.setValue(
                              `criteriosDuplicado.${i}.umbral`,
                              e.target.value === "similitud" ? 0.85 : null,
                            ),
                        })}
                      >
                        <NativeSelectOption value="exacta">Coincidencia exacta</NativeSelectOption>
                        <NativeSelectOption value="similitud">Por similitud</NativeSelectOption>
                      </NativeSelect>
                      {valores[i]?.comparacion === "similitud" && (
                        <Field className="w-40" data-invalid={Boolean(errores.criteriosDuplicado?.[i]?.umbral)}>
                          <Input
                            aria-label="Umbral de similitud"
                            type="number"
                            step="0.01"
                            min="0.5"
                            max="1"
                            {...form.register(`criteriosDuplicado.${i}.umbral`, { valueAsNumber: true })}
                          />
                          <FieldError errors={[errores.criteriosDuplicado?.[i]?.umbral]} />
                        </Field>
                      )}
                      <Button type="button" variant="ghost" onClick={() => criterios.remove(i)}>
                        Quitar
                      </Button>
                    </div>
                  </div>
                ))}
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => criterios.append({ campos: [], comparacion: "exacta", umbral: null })}
                  >
                    Agregar criterio
                  </Button>
                </div>
              </FieldSet>
              {!soloLectura && (
                <div>
                  <Button type="submit" disabled={guardar.isPending || !form.formState.isDirty}>
                    Guardar reglas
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
