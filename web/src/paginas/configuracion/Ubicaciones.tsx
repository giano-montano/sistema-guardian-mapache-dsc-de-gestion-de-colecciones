// Catálogo jerárquico de ubicaciones (RF-24): sedes, ambientes (las salas de exhibición son ambientes) y los niveles que
// el museo necesite (mueble, contenedor…). El nombre del nivel es libre: se agregan niveles sin cambiar código.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { UbicacionDatos } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { CLAVES, ErrorDe, useAlGuardar, useUbicaciones } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

type Ubicacion = NonNullable<ReturnType<typeof useUbicaciones>["data"]>[number];
const AFECTADAS = [CLAVES.ubicaciones, CLAVES.pieza];

export function Ubicaciones() {
  const { puede } = useSesion();
  const ubicaciones = useUbicaciones();
  const alGuardar = useAlGuardar(...AFECTADAS);
  const activar = useMutation({
    mutationFn: ({ id, activo }: { id: number; activo: boolean }) =>
      leer(api.ubicaciones[":id"].estado.$post({ param: { id: String(id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  // Sangría según la profundidad en el árbol.
  const porId = new Map(ubicaciones.data?.map((u) => [u.id, u]));
  const nivel = (u: Ubicacion): number =>
    u.padreId === null ? 0 : 1 + nivel(porId.get(u.padreId) ?? { ...u, padreId: null });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Al registrar una pieza basta el primer nivel (la sede o el ambiente). Una ubicación inactiva no se ofrece en
          fichas nuevas.
        </p>
        {puede("configuracion:crear") && <FormularioUbicacion />}
      </div>
      <ErrorDe error={ubicaciones.error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ubicación</TableHead>
              <TableHead>Nivel</TableHead>
              <TableHead>Piezas</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {ubicaciones.data?.map((u) => (
              <TableRow key={u.id} className={u.activo ? "" : "opacity-60"}>
                <TableCell style={{ paddingLeft: `${0.5 + nivel(u) * 1.5}rem` }}>
                  <span className="font-medium">{u.nombre}</span>{" "}
                  {!u.activo && <Badge variant="outline">Inactiva</Badge>}
                </TableCell>
                <TableCell>{u.nivel}</TableCell>
                <TableCell>{u.piezas}</TableCell>
                <TableCell className="space-x-1 text-right whitespace-nowrap">
                  {puede("configuracion:crear") && <FormularioUbicacion padre={u} />}
                  {puede("configuracion:editar") && (
                    <>
                      <FormularioUbicacion ubicacion={u} />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={activar.isPending}
                        onClick={() => activar.mutate({ id: u.id, activo: !u.activo })}
                      >
                        {u.activo ? "Desactivar" : "Activar"}
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {ubicaciones.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground">
                  Aún no hay ubicaciones. Empieza por una sede.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Crea una ubicación (dentro de `padre`, si se indica) o edita `ubicacion`. */
function FormularioUbicacion({ ubicacion, padre }: { ubicacion?: Ubicacion; padre?: Ubicacion }) {
  const [abierto, setAbierto] = useState(false);
  const ubicaciones = useUbicaciones();
  const alGuardar = useAlGuardar(...AFECTADAS);
  const form = useForm<z.input<typeof UbicacionDatos>, unknown, z.output<typeof UbicacionDatos>>({
    resolver: zodResolver(UbicacionDatos),
    values: {
      nombre: ubicacion?.nombre ?? "",
      padreId: ubicacion ? ubicacion.padreId : (padre?.id ?? null),
      nivel: ubicacion?.nivel ?? "",
      orden: ubicacion?.orden ?? 0,
    },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof UbicacionDatos>) => {
      if (ubicacion) await leer(api.ubicaciones[":id"].$put({ param: { id: String(ubicacion.id) }, json: datos }));
      else await leer(api.ubicaciones.$post({ json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      if (!ubicacion) form.reset();
      await alGuardar(ubicacion ? "Ubicación guardada" : "Ubicación creada");
    },
  });
  const errores = form.formState.errors;
  const titulo = ubicacion
    ? `Ubicación «${ubicacion.nombre}»`
    : padre
      ? `Nueva ubicación en ${padre.ruta}`
      : "Nueva sede";

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={ubicacion || padre ? "outline" : "default"} size={ubicacion || padre ? "sm" : "default"}>
          {ubicacion ? "Editar" : padre ? "Agregar dentro" : "Nueva ubicación"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="ubicacion-nombre">Nombre</FieldLabel>
              <Input id="ubicacion-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.nivel)}>
              <FieldLabel htmlFor="ubicacion-nivel">Nivel</FieldLabel>
              <Input id="ubicacion-nivel" placeholder="Sede, Ambiente, Vitrina…" {...form.register("nivel")} />
              <FieldError errors={[errores.nivel]} />
            </Field>
            {ubicacion && (
              <Field>
                <FieldLabel htmlFor="ubicacion-padre">Dentro de</FieldLabel>
                <Controller
                  control={form.control}
                  name="padreId"
                  render={({ field }) => (
                    <NativeSelect
                      id="ubicacion-padre"
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? null : Number(e.target.value))}
                    >
                      <NativeSelectOption value="">Ninguna: es de primer nivel</NativeSelectOption>
                      {ubicaciones.data
                        ?.filter((u) => u.id !== ubicacion.id)
                        .map((u) => (
                          <NativeSelectOption key={u.id} value={u.id}>
                            {u.ruta}
                          </NativeSelectOption>
                        ))}
                    </NativeSelect>
                  )}
                />
              </Field>
            )}
            <Field data-invalid={Boolean(errores.orden)}>
              <FieldLabel htmlFor="ubicacion-orden">Orden</FieldLabel>
              <Input id="ubicacion-orden" type="number" {...form.register("orden", { valueAsNumber: true })} />
              <FieldDescription>Entre las del mismo nivel, primero las de menor orden.</FieldDescription>
              <FieldError errors={[errores.orden]} />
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
