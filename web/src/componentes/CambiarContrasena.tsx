// Cambiar la propia contraseña (RF-50), desde la cabecera. La API cierra las demás sesiones; esta sigue abierta.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { CambioContrasena } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { ErrorDe, marcarErrores } from "@/componentes/comunes";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";

export function CambiarContrasena() {
  const [abierto, setAbierto] = useState(false);
  const form = useForm<z.input<typeof CambioContrasena>, unknown, z.output<typeof CambioContrasena>>({
    resolver: zodResolver(CambioContrasena),
    defaultValues: { actual: "", nueva: "" },
  });
  const cambiar = useMutation({
    mutationFn: (json: z.output<typeof CambioContrasena>) => leer(api.sesion.contrasena.$post({ json })),
    onSuccess: () => {
      setAbierto(false);
      form.reset();
      toast.success("Contraseña cambiada. Las demás sesiones se cerraron.");
    },
    onError: (e) => marcarErrores(e, form.setError),
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Mi contraseña
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => cambiar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Cambiar mi contraseña</DialogTitle>
            <DialogDescription>Se cierran tus sesiones en otros equipos; esta sigue abierta.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={cambiar.error} />
            <Field data-invalid={Boolean(errores.actual)}>
              <FieldLabel htmlFor="contrasena-actual">Contraseña actual</FieldLabel>
              <Input
                id="contrasena-actual"
                type="password"
                autoComplete="current-password"
                {...form.register("actual")}
              />
              <FieldError errors={[errores.actual]} />
            </Field>
            <Field data-invalid={Boolean(errores.nueva)}>
              <FieldLabel htmlFor="contrasena-nueva">Contraseña nueva</FieldLabel>
              <Input id="contrasena-nueva" type="password" autoComplete="new-password" {...form.register("nueva")} />
              <FieldError errors={[errores.nueva]} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={cambiar.isPending}>
              Cambiar contraseña
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
