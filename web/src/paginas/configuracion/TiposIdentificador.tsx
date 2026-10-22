// Tipos de identificador y sus reglas (RF-55): único, correlativo, formato, inmutable y regímenes en que aplica.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { TipoIdentificadorDatos } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { Casilla, ErrorDe, useAlGuardar } from "./comun";

type Datos = z.output<typeof TipoIdentificadorDatos>;
type Tipo = Awaited<ReturnType<typeof leerTipos>>[number];
const leerTipos = () => leer(api.configuracion["tipos-identificador"].reglas.$get());
const leerRegimenes = () => leer(api.configuracion.regimenes.$get());

export function TiposIdentificador() {
  const { puede } = useSesion();
  const tipos = useQuery({ queryKey: ["tipos-identificador-reglas"], queryFn: leerTipos });
  const regimenes = useQuery({ queryKey: ["regimenes"], queryFn: leerRegimenes });
  const alGuardar = useAlGuardar("tipos-identificador-reglas", "tipos-identificador", "regimenes");
  const activar = useMutation({
    mutationFn: ({ id, activo }: { id: number; activo: boolean }) =>
      leer(
        api.configuracion["tipos-identificador"][":id"].estado.$post({ param: { id: String(id) }, json: { activo } }),
      ),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  const nombreRegimen = (id: number) => regimenes.data?.find((r) => r.id === id)?.nombre ?? "—";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Las reglas se aplican al registrar y al importar piezas. Un tipo inactivo no se ofrece en fichas nuevas.
        </p>
        {puede("configuracion:crear") && <FormularioTipo />}
      </div>
      <ErrorDe error={tipos.error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tipo</TableHead>
              <TableHead>Reglas</TableHead>
              <TableHead>Formato</TableHead>
              <TableHead>Aplica a</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {tipos.data?.map((t) => (
              <TableRow key={t.id} className={t.activo ? "" : "opacity-60"}>
                <TableCell className="font-medium">
                  {t.nombre} {!t.activo && <Badge variant="outline">Inactivo</Badge>}
                </TableCell>
                <TableCell className="space-x-1">
                  {t.unico && <Badge variant="secondary">Único</Badge>}
                  {t.correlativo && <Badge variant="secondary">Correlativo</Badge>}
                  {t.inmutable && <Badge variant="secondary">Inmutable</Badge>}
                </TableCell>
                <TableCell>{t.formatoEtiqueta ?? "Libre"}</TableCell>
                <TableCell>{t.regimenIds.map(nombreRegimen).join(", ") || "Ninguno"}</TableCell>
                <TableCell className="space-x-1 text-right whitespace-nowrap">
                  {puede("configuracion:editar") && (
                    <>
                      <FormularioTipo tipo={t} />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={activar.isPending}
                        onClick={() => activar.mutate({ id: t.id, activo: !t.activo })}
                      >
                        {t.activo ? "Desactivar" : "Activar"}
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

/** Crea un tipo nuevo o, con `tipo`, cambia sus reglas. */
function FormularioTipo({ tipo }: { tipo?: Tipo }) {
  const [abierto, setAbierto] = useState(false);
  const regimenes = useQuery({ queryKey: ["regimenes"], queryFn: leerRegimenes });
  const alGuardar = useAlGuardar("tipos-identificador-reglas", "tipos-identificador", "regimenes");
  const form = useForm<z.input<typeof TipoIdentificadorDatos>, unknown, Datos>({
    resolver: zodResolver(TipoIdentificadorDatos),
    values: {
      nombre: tipo?.nombre ?? "",
      unico: tipo?.unico ?? false,
      correlativo: tipo?.correlativo ?? false,
      inmutable: tipo?.inmutable ?? false,
      formato: tipo?.formato ?? "",
      formatoEtiqueta: tipo?.formatoEtiqueta ?? "",
      regimenIds: tipo?.regimenIds ?? [],
    },
  });
  const guardar = useMutation({
    mutationFn: async (datos: Datos) => {
      if (tipo)
        await leer(
          api.configuracion["tipos-identificador"][":id"].$put({ param: { id: String(tipo.id) }, json: datos }),
        );
      else await leer(api.configuracion["tipos-identificador"].$post({ json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar(tipo ? "Reglas guardadas" : "Tipo creado");
    },
  });
  const errores = form.formState.errors;
  const elegidos = useWatch({ control: form.control, name: "regimenIds" });
  const alternar = (id: number, marcado: boolean) =>
    form.setValue("regimenIds", marcado ? [...elegidos, id] : elegidos.filter((r) => r !== id), {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={tipo ? "outline" : "default"} size={tipo ? "sm" : "default"}>
          {tipo ? "Editar" : "Nuevo tipo"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{tipo ? `Reglas de «${tipo.nombre}»` : "Nuevo tipo de identificador"}</DialogTitle>
            {tipo?.inmutable && (
              <DialogDescription>
                Los códigos ya asignados de un tipo inmutable solo se corrigen por excepción, desde la ficha.
              </DialogDescription>
            )}
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="tipo-nombre">Nombre</FieldLabel>
              <Input id="tipo-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.unico)}>
              <div className="flex flex-wrap gap-4">
                <Casilla {...form.register("unico")}>Único entre piezas</Casilla>
                <Casilla {...form.register("correlativo")}>Correlativo</Casilla>
                <Casilla {...form.register("inmutable")}>Inmutable tras asignarse</Casilla>
              </div>
              <FieldError errors={[errores.unico]} />
            </Field>
            <Field data-invalid={Boolean(errores.formato)}>
              <FieldLabel htmlFor="tipo-formato">Formato (expresión regular)</FieldLabel>
              <Input id="tipo-formato" placeholder="^\d{4}$" className="font-mono" {...form.register("formato")} />
              <FieldDescription>Vacío: el código es libre.</FieldDescription>
              <FieldError errors={[errores.formato]} />
            </Field>
            <Field data-invalid={Boolean(errores.formatoEtiqueta)}>
              <FieldLabel htmlFor="tipo-formato-etiqueta">Cómo se explica el formato</FieldLabel>
              <Input id="tipo-formato-etiqueta" placeholder="4 dígitos" {...form.register("formatoEtiqueta")} />
              <FieldError errors={[errores.formatoEtiqueta]} />
            </Field>
            <FieldSet data-invalid={Boolean(errores.regimenIds)}>
              <FieldLegend variant="label">Regímenes de tenencia en que aplica</FieldLegend>
              {regimenes.data?.map((r) => (
                <Casilla
                  key={r.id}
                  checked={elegidos.includes(r.id)}
                  onChange={(e) => alternar(r.id, e.target.checked)}
                >
                  {r.nombre}
                  {!r.activo && " (inactivo)"}
                </Casilla>
              ))}
              <FieldError errors={[errores.regimenIds]} />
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
