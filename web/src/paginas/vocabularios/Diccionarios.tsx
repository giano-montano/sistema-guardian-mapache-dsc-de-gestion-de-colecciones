// Diccionarios cerrados (RF-18): listas simples de valores para los campos sin jerarquía. Un valor no se elimina; se
// desactiva y deja de ofrecerse en registros nuevos (RN-11).
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { DiccionarioNuevo, ValorDiccionarioDatos } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { CLAVES, ErrorDe, useAlGuardar, useDiccionarios } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

type Diccionario = NonNullable<ReturnType<typeof useDiccionarios>["data"]>[number];
type Valor = Diccionario["valores"][number];

export function Diccionarios() {
  const { puede } = useSesion();
  const diccionarios = useDiccionarios();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Los cambios se ven en los formularios al instante. Un valor inactivo sigue en las fichas que ya lo tienen.
        </p>
        {puede("configuracion:crear") && <NuevoDiccionario />}
      </div>
      <ErrorDe error={diccionarios.error} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {diccionarios.data?.map((d) => (
          <TarjetaDiccionario key={d.id} diccionario={d} />
        ))}
      </div>
    </div>
  );
}

function TarjetaDiccionario({ diccionario: d }: { diccionario: Diccionario }) {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar(CLAVES.diccionarios);
  const form = useForm<z.input<typeof ValorDiccionarioDatos>, unknown, z.output<typeof ValorDiccionarioDatos>>({
    resolver: zodResolver(ValorDiccionarioDatos),
    defaultValues: { etiqueta: "" },
  });
  const agregar = useMutation({
    mutationFn: (datos: z.output<typeof ValorDiccionarioDatos>) =>
      leer(api.vocabularios.diccionarios[":id"].valores.$post({ param: { id: String(d.id) }, json: datos })),
    onSuccess: async () => {
      form.reset();
      await alGuardar("Valor agregado");
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{d.nombre}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {d.valores.length === 0 && <p className="text-sm text-muted-foreground">Sin valores todavía.</p>}
        <ul className="space-y-1">
          {d.valores.map((v) => (
            <FilaValor key={v.id} valor={v} />
          ))}
        </ul>
        {puede("configuracion:crear") && (
          <form
            onSubmit={(e) => void form.handleSubmit((datos) => agregar.mutate(datos))(e)}
            noValidate
            className="space-y-1"
          >
            <ErrorDe error={agregar.error} />
            <div className="flex gap-2">
              <Input
                aria-label={`Nuevo valor de ${d.nombre}`}
                placeholder="Nuevo valor"
                {...form.register("etiqueta")}
              />
              <Button type="submit" variant="outline" disabled={agregar.isPending}>
                Agregar
              </Button>
            </div>
            <FieldError errors={[form.formState.errors.etiqueta]} />
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function FilaValor({ valor: v }: { valor: Valor }) {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar(CLAVES.diccionarios);
  const activar = useMutation({
    mutationFn: () =>
      leer(api.vocabularios.valores[":id"].estado.$post({ param: { id: String(v.id) }, json: { activo: !v.activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  return (
    <li className={cn("flex items-center gap-2 text-sm", !v.activo && "opacity-60")}>
      <span className="flex-1">
        {v.etiqueta} {!v.activo && <Badge variant="outline">Inactivo</Badge>}
      </span>
      {puede("configuracion:editar") && (
        <>
          <EditarValor valor={v} />
          <Button variant="ghost" size="sm" disabled={activar.isPending} onClick={() => activar.mutate()}>
            {v.activo ? "Desactivar" : "Activar"}
          </Button>
        </>
      )}
    </li>
  );
}

function EditarValor({ valor }: { valor: Valor }) {
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.diccionarios);
  const form = useForm<z.input<typeof ValorDiccionarioDatos>, unknown, z.output<typeof ValorDiccionarioDatos>>({
    resolver: zodResolver(ValorDiccionarioDatos),
    values: { etiqueta: valor.etiqueta, orden: valor.orden },
  });
  const guardar = useMutation({
    mutationFn: (datos: z.output<typeof ValorDiccionarioDatos>) =>
      leer(api.vocabularios.valores[":id"].$put({ param: { id: String(valor.id) }, json: datos })),
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar("Valor guardado");
    },
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Editar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Valor «{valor.etiqueta}»</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.etiqueta)}>
              <FieldLabel htmlFor="valor-etiqueta">Valor</FieldLabel>
              <Input id="valor-etiqueta" {...form.register("etiqueta")} />
              <FieldError errors={[errores.etiqueta]} />
            </Field>
            <Field data-invalid={Boolean(errores.orden)}>
              <FieldLabel htmlFor="valor-orden">Orden en los formularios</FieldLabel>
              <Input id="valor-orden" type="number" {...form.register("orden", { valueAsNumber: true })} />
              <FieldError errors={[errores.orden]} />
            </Field>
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

function NuevoDiccionario() {
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.diccionarios);
  const form = useForm<z.input<typeof DiccionarioNuevo>, unknown, z.output<typeof DiccionarioNuevo>>({
    resolver: zodResolver(DiccionarioNuevo),
    defaultValues: { nombre: "" },
  });
  const crear = useMutation({
    mutationFn: (datos: z.output<typeof DiccionarioNuevo>) =>
      leer(api.vocabularios.diccionarios.$post({ json: datos })),
    onSuccess: async () => {
      setAbierto(false);
      form.reset();
      await alGuardar("Diccionario creado");
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button size="sm">Nuevo diccionario</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => crear.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Nuevo diccionario</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={crear.error} />
            <Field data-invalid={Boolean(form.formState.errors.nombre)}>
              <FieldLabel htmlFor="diccionario-nombre">Nombre</FieldLabel>
              <Input id="diccionario-nombre" {...form.register("nombre")} />
              <FieldError errors={[form.formState.errors.nombre]} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={crear.isPending}>
              Crear
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
