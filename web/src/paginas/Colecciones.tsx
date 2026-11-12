// Colecciones y subcolecciones (RF-07), con el régimen de tenencia y las condiciones de uso que reciben por omisión sus
// piezas nuevas (RF-09). No hay límite de cantidad ni de niveles; nada se elimina, se desactiva.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ColeccionDatos } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Encabezado } from "@/componentes/Encabezado";
import { CLAVES, ErrorDe, useAlGuardar, useColecciones, useRegimenes } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

type Coleccion = NonNullable<ReturnType<typeof useColecciones>["data"]>[number];
const AFECTADAS = [CLAVES.colecciones, CLAVES.pieza];

export function Colecciones() {
  const { puede } = useSesion();
  const colecciones = useColecciones();
  const regimenes = useRegimenes();
  const alGuardar = useAlGuardar(...AFECTADAS);
  const activar = useMutation({
    mutationFn: ({ id, activo }: { id: number; activo: boolean }) =>
      leer(api.colecciones[":id"].estado.$post({ param: { id: String(id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  if (!puede("colecciones:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para administrar las colecciones.</AlertDescription>
      </Alert>
    );
  const regimen = (id: number | null) => regimenes.data?.find((r) => r.id === id)?.nombre;

  return (
    <div className="space-y-4">
      <Encabezado
        titulo="Colecciones"
        descripcion="Los grupos en que el museo organiza sus piezas. Una colección puede tener subcolecciones, y una pieza puede no pertenecer a ninguna."
        pasos={[
          "Crea una colección con «Nueva colección». Para una subcolección, elige dentro de cuál va.",
          "Al registrar o editar una pieza, elige su colección en la ficha.",
          "Si una colección ya no se usa, desactívala: deja de ofrecerse en fichas nuevas, y las piezas que la tienen la conservan.",
        ]}
        acciones={puede("colecciones:crear") && <FormularioColeccion />}
      />
      <ErrorDe error={colecciones.error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Colección</TableHead>
              <TableHead>Régimen por omisión</TableHead>
              <TableHead>Piezas</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {colecciones.data?.map((c) => (
              <TableRow key={c.id} className={c.activo ? "" : "opacity-60"}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{c.ruta}</span> {!c.activo && <Badge variant="outline">Inactiva</Badge>}
                  {c.condicionesUso && <p className="text-xs text-muted-foreground">{c.condicionesUso}</p>}
                </TableCell>
                <TableCell>{regimen(c.regimenId) ?? "—"}</TableCell>
                <TableCell>{c.piezas}</TableCell>
                <TableCell className="space-x-1 text-right whitespace-nowrap">
                  {puede("colecciones:editar") && (
                    <>
                      <FormularioColeccion coleccion={c} />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={activar.isPending}
                        onClick={() => activar.mutate({ id: c.id, activo: !c.activo })}
                      >
                        {c.activo ? "Desactivar" : "Activar"}
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {colecciones.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground">
                  Aún no hay colecciones.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

const aId = (v: string) => (v === "" ? null : Number(v));

function FormularioColeccion({ coleccion }: { coleccion?: Coleccion }) {
  const [abierto, setAbierto] = useState(false);
  const colecciones = useColecciones();
  const regimenes = useRegimenes();
  const alGuardar = useAlGuardar(...AFECTADAS);
  const form = useForm<z.input<typeof ColeccionDatos>, unknown, z.output<typeof ColeccionDatos>>({
    resolver: zodResolver(ColeccionDatos),
    values: {
      nombre: coleccion?.nombre ?? "",
      padreId: coleccion?.padreId ?? null,
      descripcion: coleccion?.descripcion ?? "",
      regimenId: coleccion?.regimenId ?? null,
      condicionesUso: coleccion?.condicionesUso ?? "",
    },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof ColeccionDatos>) => {
      if (coleccion) await leer(api.colecciones[":id"].$put({ param: { id: String(coleccion.id) }, json: datos }));
      else await leer(api.colecciones.$post({ json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      if (!coleccion) form.reset();
      await alGuardar(coleccion ? "Colección guardada" : "Colección creada");
    },
  });
  const errores = form.formState.errors;
  // Una colección no puede quedar dentro de sí misma; la API también impide elegir una de sus subcolecciones.
  const padres = colecciones.data?.filter((c) => c.id !== coleccion?.id && (c.activo || c.id === coleccion?.padreId));

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={coleccion ? "outline" : "default"} size={coleccion ? "sm" : "default"}>
          {coleccion ? "Editar" : "Nueva colección"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{coleccion ? `Colección «${coleccion.nombre}»` : "Nueva colección"}</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="coleccion-nombre">Nombre</FieldLabel>
              <Input id="coleccion-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="coleccion-padre">Dentro de</FieldLabel>
              <Controller
                control={form.control}
                name="padreId"
                render={({ field }) => (
                  <NativeSelect
                    id="coleccion-padre"
                    value={field.value ?? ""}
                    onChange={(e) => field.onChange(aId(e.target.value))}
                  >
                    <NativeSelectOption value="">Ninguna: es una colección principal</NativeSelectOption>
                    {padres?.map((c) => (
                      <NativeSelectOption key={c.id} value={c.id}>
                        {c.ruta}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="coleccion-regimen">Régimen de tenencia por omisión</FieldLabel>
              <Controller
                control={form.control}
                name="regimenId"
                render={({ field }) => (
                  <NativeSelect
                    id="coleccion-regimen"
                    value={field.value ?? ""}
                    onChange={(e) => field.onChange(aId(e.target.value))}
                  >
                    <NativeSelectOption value="">Ninguno</NativeSelectOption>
                    {regimenes.data
                      ?.filter((r) => r.activo || r.id === field.value)
                      .map((r) => (
                        <NativeSelectOption key={r.id} value={r.id}>
                          {r.nombre}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                )}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="coleccion-condiciones">Condiciones de uso</FieldLabel>
              <Textarea id="coleccion-condiciones" rows={2} {...form.register("condicionesUso")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="coleccion-descripcion">Descripción</FieldLabel>
              <Textarea id="coleccion-descripcion" rows={3} {...form.register("descripcion")} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={guardar.isPending}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
