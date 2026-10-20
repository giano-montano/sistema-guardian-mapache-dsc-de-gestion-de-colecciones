// Ficha de una pieza (RF-44), su edición (RF-01) y la baja o restauración (RF-13), según los permisos.
// PROTOTIPO DE ARQUITECTURA: faltan fotos, documentos, historiales, datos de origen y el resto de los campos.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Baja, PiezaCambios } from "@matp/esquemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const fecha = (iso: string) => new Date(iso).toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short" });

export function FichaPieza() {
  const id = useParams().id!;
  const { puede } = useSesion();
  const ficha = useQuery({
    queryKey: ["pieza", id],
    queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id } })),
  });

  if (ficha.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (ficha.error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{ficha.error.message}</AlertDescription>
      </Alert>
    );
  const p = ficha.data;

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2">
          <div>
            <CardTitle className="text-xl">{p.denominacion}</CardTitle>
            <div className="mt-2 flex flex-wrap gap-1">
              {p.identificadores.map((i) => (
                <Badge key={i.id} variant="secondary">
                  {i.tipo}: {i.valorOriginal}
                </Badge>
              ))}
            </div>
          </div>
          {p.bajaEn && <Badge variant="destructive">Dada de baja</Badge>}
        </CardHeader>
        <CardContent className="space-y-4">
          {p.bajaEn ? (
            <Alert>
              <AlertDescription>
                Dada de baja el {fecha(p.bajaEn)}. Motivo: {p.bajaMotivo}
              </AlertDescription>
            </Alert>
          ) : null}
          {puede("piezas:editar") && !p.bajaEn ? (
            <EditarFicha id={id} denominacion={p.denominacion} descripcion={p.descripcion ?? ""} />
          ) : (
            <p className="whitespace-pre-line">
              {p.descripcion || <span className="text-muted-foreground">Sin descripción</span>}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Registrada por</span> {p.creadoPor}, {fecha(p.creadoEn)}
            </p>
            <p>
              <span className="text-muted-foreground">Último cambio</span> {p.modificadoPor}, {fecha(p.modificadoEn)}
            </p>
          </CardContent>
        </Card>
        {puede("piezas:aprobar") && (p.bajaEn ? <Restaurar id={id} /> : <DarDeBaja id={id} />)}
        <Button variant="ghost" asChild>
          <Link to="/piezas">← Volver a la búsqueda</Link>
        </Button>
      </div>
    </div>
  );
}

function useRefrescarPieza(id: string) {
  const cliente = useQueryClient();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: ["pieza", id] }),
      cliente.invalidateQueries({ queryKey: ["piezas"] }),
    ]);
}

function EditarFicha({ id, denominacion, descripcion }: { id: string; denominacion: string; descripcion: string }) {
  const refrescar = useRefrescarPieza(id);
  const form = useForm<z.input<typeof PiezaCambios>, unknown, z.output<typeof PiezaCambios>>({
    resolver: zodResolver(PiezaCambios),
    values: { denominacion, descripcion },
  });
  const guardar = useMutation({
    mutationFn: (cambios: z.output<typeof PiezaCambios>) =>
      leer(api.piezas[":id"].$patch({ param: { id }, json: cambios })),
    onSuccess: async () => {
      await refrescar();
      toast.success("Cambios guardados");
    },
  });
  const errores = form.formState.errors;

  return (
    <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
      <FieldGroup>
        {guardar.error && (
          <Alert variant="destructive">
            <AlertDescription>{guardar.error.message}</AlertDescription>
          </Alert>
        )}
        <Field data-invalid={Boolean(errores.denominacion)}>
          <FieldLabel htmlFor="denominacion">Denominación</FieldLabel>
          <Input id="denominacion" {...form.register("denominacion")} />
          <FieldError errors={[errores.denominacion]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="descripcion">Descripción</FieldLabel>
          <Textarea id="descripcion" rows={5} {...form.register("descripcion")} />
        </Field>
        <div>
          <Button type="submit" disabled={guardar.isPending || !form.formState.isDirty}>
            {guardar.isPending ? "Guardando…" : "Guardar cambios"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

function DarDeBaja({ id }: { id: string }) {
  const [abierto, setAbierto] = useState(false);
  const refrescar = useRefrescarPieza(id);
  const form = useForm({ resolver: zodResolver(Baja), defaultValues: { motivo: "" } });
  const baja = useMutation({
    mutationFn: (datos: z.output<typeof Baja>) => leer(api.piezas[":id"].baja.$post({ param: { id }, json: datos })),
    onSuccess: async () => {
      setAbierto(false);
      await refrescar();
      toast.success("Pieza dada de baja");
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="destructive" className="w-full">
          Dar de baja
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => baja.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Dar de baja la pieza</DialogTitle>
            <DialogDescription>
              No se borra: deja de salir en las búsquedas y conserva su historial. Se puede restaurar.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-4">
            {baja.error && (
              <Alert variant="destructive">
                <AlertDescription>{baja.error.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={Boolean(form.formState.errors.motivo)}>
              <FieldLabel htmlFor="motivo">Motivo</FieldLabel>
              <Textarea id="motivo" {...form.register("motivo")} />
              <FieldError errors={[form.formState.errors.motivo]} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={baja.isPending}>
              Confirmar la baja
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Restaurar({ id }: { id: string }) {
  const refrescar = useRefrescarPieza(id);
  const restaurar = useMutation({
    mutationFn: () => leer(api.piezas[":id"].restaurar.$post({ param: { id } })),
    onSuccess: async () => {
      await refrescar();
      toast.success("Pieza restaurada");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Button variant="outline" className="w-full" disabled={restaurar.isPending} onClick={() => restaurar.mutate()}>
      Restaurar la pieza
    </Button>
  );
}
