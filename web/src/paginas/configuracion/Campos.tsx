// Catálogo de campos de la ficha (RF-54): los base se ajustan; los adicionales se crean y se desactivan.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { CampoCambios, CampoNuevo, ETIQUETAS_TIPO_CAMPO, TIPOS_CAMPO_NUEVO } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { useForm, useWatch, type FieldError as ErrorDeCampo, type UseFormRegisterReturn } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { Casilla, CLAVES, ErrorDe, useAlGuardar, useCampos, useDiccionarios, useTesauros } from "@/componentes/comunes";

type Campo = NonNullable<ReturnType<typeof useCampos>["data"]>[number];

export function Campos() {
  const { puede } = useSesion();
  const campos = useCampos();
  const tesauros = useTesauros();
  const diccionarios = useDiccionarios();
  const vocabulario = (c: Campo) =>
    tesauros.data?.find((t) => t.id === c.tesauroId)?.nombre ??
    diccionarios.data?.find((d) => d.id === c.diccionarioId)?.nombre;
  const alGuardar = useAlGuardar(CLAVES.campos);
  const activar = useMutation({
    mutationFn: ({ id, activo }: { id: number; activo: boolean }) =>
      leer(api.configuracion.campos[":id"].estado.$post({ param: { id: String(id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Los campos base no se pueden desactivar, pero sí ajustar. Un campo obligatorio que falta marca la pieza como
          incompleta.
        </p>
        <ErrorDe error={campos.error} />
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campo</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Grupo</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {campos.data?.map((c) => (
                <TableRow key={c.id} className={c.activo ? "" : "opacity-60"}>
                  <TableCell>
                    <span className="font-medium">{c.etiqueta}</span>{" "}
                    {c.obligatorio && <Badge variant="secondary">Obligatorio</Badge>}{" "}
                    {c.esBase && <Badge variant="outline">Base</Badge>}{" "}
                    {!c.activo && <Badge variant="outline">Inactivo</Badge>}
                  </TableCell>
                  <TableCell>
                    {ETIQUETAS_TIPO_CAMPO[c.tipo]}
                    {vocabulario(c) && <span className="block text-xs text-muted-foreground">{vocabulario(c)}</span>}
                    {c.tipo === "termino" && c.tesauroId === null && (
                      <span className="block text-xs text-destructive">Sin tesauro: elige uno en «Ajustar»</span>
                    )}
                  </TableCell>
                  <TableCell>{c.grupo}</TableCell>
                  <TableCell className="space-x-1 text-right whitespace-nowrap">
                    {puede("configuracion:editar") && (
                      <>
                        <EditarCampo campo={c} />
                        {!c.esBase && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={activar.isPending}
                            onClick={() => activar.mutate({ id: c.id, activo: !c.activo })}
                          >
                            {c.activo ? "Desactivar" : "Activar"}
                          </Button>
                        )}
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      {puede("configuracion:crear") && <NuevoCampo />}
    </div>
  );
}

function EditarCampo({ campo }: { campo: Campo }) {
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.campos);
  const form = useForm<z.input<typeof CampoCambios>, unknown, z.output<typeof CampoCambios>>({
    resolver: zodResolver(CampoCambios),
    values: {
      etiqueta: campo.etiqueta,
      grupo: campo.grupo,
      orden: campo.orden,
      obligatorio: campo.obligatorio,
      ...(campo.tipo === "termino" && { tesauroId: campo.tesauroId }),
      ...(campo.tipo === "diccionario" && { diccionarioId: campo.diccionarioId }),
    },
  });
  const guardar = useMutation({
    mutationFn: (cambios: z.output<typeof CampoCambios>) =>
      leer(api.configuracion.campos[":id"].$patch({ param: { id: String(campo.id) }, json: cambios })),
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar();
    },
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Ajustar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Ajustar «{campo.etiqueta}»</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.etiqueta)}>
              <FieldLabel htmlFor="etiqueta">Etiqueta</FieldLabel>
              <Input id="etiqueta" {...form.register("etiqueta")} />
              <FieldError errors={[errores.etiqueta]} />
            </Field>
            <Field data-invalid={Boolean(errores.grupo)}>
              <FieldLabel htmlFor="grupo">Grupo del formulario</FieldLabel>
              <Input id="grupo" {...form.register("grupo")} />
              <FieldError errors={[errores.grupo]} />
            </Field>
            <Field data-invalid={Boolean(errores.orden)}>
              <FieldLabel htmlFor="orden">Orden</FieldLabel>
              <Input id="orden" type="number" {...form.register("orden", { valueAsNumber: true })} />
              <FieldError errors={[errores.orden]} />
            </Field>
            <SelectorVocabulario
              tipo={campo.tipo}
              tesauro={form.register("tesauroId", { setValueAs: aId })}
              diccionario={form.register("diccionarioId", { setValueAs: aId })}
              errorTesauro={errores.tesauroId}
              errorDiccionario={errores.diccionarioId}
            />
            <Casilla {...form.register("obligatorio")}>Obligatorio</Casilla>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={guardar.isPending || !form.formState.isDirty}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NuevoCampo() {
  const alGuardar = useAlGuardar(CLAVES.campos);
  const form = useForm<z.input<typeof CampoNuevo>, unknown, z.output<typeof CampoNuevo>>({
    resolver: zodResolver(CampoNuevo),
    defaultValues: { etiqueta: "", tipo: "texto", grupo: "", obligatorio: false, tesauroId: null, diccionarioId: null },
  });
  const crear = useMutation({
    mutationFn: (datos: z.output<typeof CampoNuevo>) => leer(api.configuracion.campos.$post({ json: datos })),
    onSuccess: async () => {
      form.reset();
      await alGuardar("Campo agregado");
    },
  });
  const errores = form.formState.errors;
  const tipo = useWatch({ control: form.control, name: "tipo" });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nuevo campo</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => crear.mutate(d))(e)} noValidate>
          <FieldGroup>
            <ErrorDe error={crear.error} />
            <Field data-invalid={Boolean(errores.etiqueta)}>
              <FieldLabel htmlFor="nuevo-etiqueta">Etiqueta</FieldLabel>
              <Input id="nuevo-etiqueta" placeholder="Taller o comunidad" {...form.register("etiqueta")} />
              <FieldError errors={[errores.etiqueta]} />
            </Field>
            <Field data-invalid={Boolean(errores.tipo)}>
              <FieldLabel htmlFor="nuevo-tipo">Tipo</FieldLabel>
              <NativeSelect
                id="nuevo-tipo"
                {...form.register("tipo", {
                  // El vocabulario va con el tipo: al cambiarlo, se elige de nuevo.
                  onChange: () => {
                    form.setValue("tesauroId", null);
                    form.setValue("diccionarioId", null);
                  },
                })}
              >
                {TIPOS_CAMPO_NUEVO.map((t) => (
                  <NativeSelectOption key={t} value={t}>
                    {ETIQUETAS_TIPO_CAMPO[t]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[errores.tipo]} />
            </Field>
            <SelectorVocabulario
              tipo={tipo}
              tesauro={form.register("tesauroId", { setValueAs: aId })}
              diccionario={form.register("diccionarioId", { setValueAs: aId })}
              errorTesauro={errores.tesauroId}
              errorDiccionario={errores.diccionarioId}
            />
            <Field data-invalid={Boolean(errores.grupo)}>
              <FieldLabel htmlFor="nuevo-grupo">Grupo del formulario</FieldLabel>
              <Input id="nuevo-grupo" placeholder="Catalogación" {...form.register("grupo")} />
              <FieldError errors={[errores.grupo]} />
            </Field>
            <Casilla {...form.register("obligatorio")}>Obligatorio</Casilla>
            <Button type="submit" disabled={crear.isPending}>
              Agregar campo
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

/** Lo que llega de un `<select>`: un id, o vacío para «ninguno». */
const aId = (v: string) => (v ? Number(v) : null);

/** El tesauro de un campo de término o el diccionario de uno de diccionario (RF-54). Para otros tipos, nada. */
function SelectorVocabulario(props: {
  tipo: string;
  tesauro: UseFormRegisterReturn;
  diccionario: UseFormRegisterReturn;
  errorTesauro?: ErrorDeCampo;
  errorDiccionario?: ErrorDeCampo;
}) {
  const tesauros = useTesauros();
  const diccionarios = useDiccionarios();
  if (props.tipo === "termino")
    return (
      <Field data-invalid={Boolean(props.errorTesauro)}>
        <FieldLabel htmlFor="campo-tesauro">Tesauro</FieldLabel>
        <NativeSelect id="campo-tesauro" {...props.tesauro}>
          <NativeSelectOption value="">Elige un tesauro…</NativeSelectOption>
          {/* Los inactivos aparecen para que se vea el actual de un campo; la API no deja elegir uno nuevo inactivo. */}
          {tesauros.data?.map((t) => (
            <NativeSelectOption key={t.id} value={t.id}>
              {t.nombre}
              {!t.activo && " (inactivo)"}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldError errors={[props.errorTesauro]} />
      </Field>
    );
  if (props.tipo === "diccionario")
    return (
      <Field data-invalid={Boolean(props.errorDiccionario)}>
        <FieldLabel htmlFor="campo-diccionario">Diccionario</FieldLabel>
        <NativeSelect id="campo-diccionario" {...props.diccionario}>
          <NativeSelectOption value="">Elige un diccionario…</NativeSelectOption>
          {diccionarios.data?.map((d) => (
            <NativeSelectOption key={d.id} value={d.id}>
              {d.nombre}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldError errors={[props.errorDiccionario]} />
      </Field>
    );
  return null;
}
