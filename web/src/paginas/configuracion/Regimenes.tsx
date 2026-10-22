// Regímenes de tenencia (RF-56) y los tipos de identificador que admite cada uno.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { RegimenTenenciaDatos } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { Casilla, ErrorDe, useAlGuardar } from "./comun";

type Datos = z.output<typeof RegimenTenenciaDatos>;
type Regimen = Awaited<ReturnType<typeof leerRegimenes>>[number];
const leerRegimenes = () => leer(api.configuracion.regimenes.$get());
const leerTipos = () => leer(api.configuracion["tipos-identificador"].reglas.$get());

export function Regimenes() {
  const { puede } = useSesion();
  const regimenes = useQuery({ queryKey: ["regimenes"], queryFn: leerRegimenes });
  const tipos = useQuery({ queryKey: ["tipos-identificador-reglas"], queryFn: leerTipos });
  const alGuardar = useAlGuardar("regimenes", "tipos-identificador-reglas");
  const activar = useMutation({
    mutationFn: ({ id, activo }: { id: number; activo: boolean }) =>
      leer(api.configuracion.regimenes[":id"].estado.$post({ param: { id: String(id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  const nombreTipo = (id: number) => tipos.data?.find((t) => t.id === id)?.nombre ?? "—";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Un régimen inactivo no se ofrece en fichas nuevas; las piezas que ya lo tienen lo conservan.
        </p>
        {puede("configuracion:crear") && <FormularioRegimen />}
      </div>
      <ErrorDe error={regimenes.error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Régimen</TableHead>
              <TableHead>Identificadores que admite</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {regimenes.data?.map((r) => (
              <TableRow key={r.id} className={r.activo ? "" : "opacity-60"}>
                <TableCell>
                  <span className="font-medium">{r.nombre}</span>{" "}
                  {!r.activo && <Badge variant="outline">Inactivo</Badge>}
                  {r.descripcion && <p className="text-xs whitespace-normal text-muted-foreground">{r.descripcion}</p>}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {r.tipoIdentificadorIds.map(nombreTipo).join(", ") || "Ninguno"}
                </TableCell>
                <TableCell className="space-x-1 text-right whitespace-nowrap">
                  {puede("configuracion:editar") && (
                    <>
                      <FormularioRegimen regimen={r} />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={activar.isPending}
                        onClick={() => activar.mutate({ id: r.id, activo: !r.activo })}
                      >
                        {r.activo ? "Desactivar" : "Activar"}
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function FormularioRegimen({ regimen }: { regimen?: Regimen }) {
  const [abierto, setAbierto] = useState(false);
  const tipos = useQuery({ queryKey: ["tipos-identificador-reglas"], queryFn: leerTipos });
  const alGuardar = useAlGuardar("regimenes", "tipos-identificador-reglas");
  const form = useForm<z.input<typeof RegimenTenenciaDatos>, unknown, Datos>({
    resolver: zodResolver(RegimenTenenciaDatos),
    values: {
      nombre: regimen?.nombre ?? "",
      descripcion: regimen?.descripcion ?? "",
      tipoIdentificadorIds: regimen?.tipoIdentificadorIds ?? [],
    },
  });
  const guardar = useMutation({
    mutationFn: async (datos: Datos) => {
      if (regimen)
        await leer(api.configuracion.regimenes[":id"].$put({ param: { id: String(regimen.id) }, json: datos }));
      else await leer(api.configuracion.regimenes.$post({ json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar(regimen ? "Régimen guardado" : "Régimen creado");
    },
  });
  const errores = form.formState.errors;
  const elegidos = useWatch({ control: form.control, name: "tipoIdentificadorIds" });
  const alternar = (id: number, marcado: boolean) =>
    form.setValue("tipoIdentificadorIds", marcado ? [...elegidos, id] : elegidos.filter((t) => t !== id), {
      shouldDirty: true,
    });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={regimen ? "outline" : "default"} size={regimen ? "sm" : "default"}>
          {regimen ? "Editar" : "Nuevo régimen"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{regimen ? `Régimen «${regimen.nombre}»` : "Nuevo régimen de tenencia"}</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="regimen-nombre">Nombre</FieldLabel>
              <Input id="regimen-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.descripcion)}>
              <FieldLabel htmlFor="regimen-descripcion">Qué implica</FieldLabel>
              <Textarea id="regimen-descripcion" rows={3} {...form.register("descripcion")} />
              <FieldError errors={[errores.descripcion]} />
            </Field>
            <FieldSet>
              <FieldLegend variant="label">Tipos de identificador que admite</FieldLegend>
              {tipos.data?.map((t) => (
                <Casilla
                  key={t.id}
                  checked={elegidos.includes(t.id)}
                  onChange={(e) => alternar(t.id, e.target.checked)}
                >
                  {t.nombre}
                  {!t.activo && " (inactivo)"}
                </Casilla>
              ))}
            </FieldSet>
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
