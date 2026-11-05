// Administración de usuarios (RF-51, RF-53): lista, alta con rol, editar el nombre, activar o desactivar, cambiar el rol
// y restablecer la contraseña. Los roles se editan en Seguridad › Roles (RF-52).
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ContrasenaRestablecida, UsuarioNuevo } from "@matp/esquemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorDe } from "@/componentes/comunes";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

export function Usuarios() {
  const { puede, sesion } = useSesion();
  const cliente = useQueryClient();
  const usuarios = useQuery({ queryKey: ["usuarios"], queryFn: () => leer(api.acceso.usuarios.$get()) });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => leer(api.acceso.roles.$get()) });
  const cambiar = useMutation({
    mutationFn: ({ id, ...json }: { id: string; activo?: boolean; rolId?: number }) =>
      leer(api.acceso.usuarios[":id"].$patch({ param: { id }, json })),
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: ["usuarios"] });
      toast.success("Usuario actualizado");
    },
    // Por ejemplo, RF-53: «Debe quedar al menos un administrador activo».
    onError: (e) => toast.error(e.message),
  });

  if (!puede("seguridad:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver los usuarios.</AlertDescription>
      </Alert>
    );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Usuarios</h2>
        {usuarios.error && (
          <Alert variant="destructive">
            <AlertDescription>{usuarios.error.message}</AlertDescription>
          </Alert>
        )}
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Usuario</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {usuarios.data?.map((u) => (
                <TableRow key={u.id} className={u.activo ? "" : "opacity-60"}>
                  <TableCell>
                    {u.nombre} {!u.activo && <Badge variant="outline">Desactivado</Badge>}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{u.usuario}</TableCell>
                  <TableCell>
                    {puede("seguridad:editar") ? (
                      <NativeSelect
                        aria-label={`Rol de ${u.nombre}`}
                        value={u.rolId ?? 0}
                        onChange={(e) => cambiar.mutate({ id: u.id, rolId: Number(e.target.value) })}
                      >
                        {roles.data?.map((r) => (
                          <NativeSelectOption key={r.id} value={r.id}>
                            {r.nombre}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : (
                      u.rol
                    )}
                  </TableCell>
                  <TableCell className="space-x-1 text-right whitespace-nowrap">
                    {puede("seguridad:editar") && <EditarUsuario usuario={u} propio={u.id === sesion?.usuario.id} />}
                    {puede("seguridad:editar") && u.id !== sesion?.usuario.id && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => cambiar.mutate({ id: u.id, activo: !u.activo })}
                      >
                        {u.activo ? "Desactivar" : "Activar"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      {puede("seguridad:crear") && <NuevoUsuario roles={roles.data ?? []} />}
    </div>
  );
}

/** Cambiar el nombre y poner una contraseña nueva (RF-51). La nueva cierra las sesiones abiertas del usuario. */
/** `propio`: la fila del que edita. Su contraseña se cambia con «Mi contraseña»: restablecerla cerraría su sesión. */
function EditarUsuario({
  usuario,
  propio,
}: {
  usuario: { id: string; nombre: string; usuario: string };
  propio: boolean;
}) {
  const cliente = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState(usuario.nombre);
  const form = useForm<z.input<typeof ContrasenaRestablecida>, unknown, z.output<typeof ContrasenaRestablecida>>({
    resolver: zodResolver(ContrasenaRestablecida),
    defaultValues: { contrasena: "" },
  });
  const renombrar = useMutation({
    mutationFn: () => leer(api.acceso.usuarios[":id"].$patch({ param: { id: usuario.id }, json: { nombre } })),
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: ["usuarios"] });
      toast.success("Nombre cambiado");
    },
  });
  const restablecer = useMutation({
    mutationFn: (json: z.output<typeof ContrasenaRestablecida>) =>
      leer(api.acceso.usuarios[":id"].contrasena.$post({ param: { id: usuario.id }, json })),
    onSuccess: () => {
      form.reset();
      toast.success("Contraseña restablecida. Entrégasela al usuario por un medio seguro.");
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Editar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar a {usuario.usuario}</DialogTitle>
          <DialogDescription>Cada cambio queda en la auditoría.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <ErrorDe error={renombrar.error ?? restablecer.error} />
          <Field>
            <FieldLabel htmlFor={`nombre-${usuario.id}`}>Nombre</FieldLabel>
            <div className="flex gap-2">
              <Input id={`nombre-${usuario.id}`} value={nombre} onChange={(e) => setNombre(e.target.value)} />
              <Button
                variant="secondary"
                disabled={renombrar.isPending || !nombre.trim() || nombre === usuario.nombre}
                onClick={() => renombrar.mutate()}
              >
                Guardar
              </Button>
            </div>
          </Field>
          {!propio && (
            <form onSubmit={(e) => void form.handleSubmit((d) => restablecer.mutate(d))(e)} noValidate>
              <Field data-invalid={Boolean(form.formState.errors.contrasena)}>
                <FieldLabel htmlFor={`contrasena-${usuario.id}`}>Contraseña nueva</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id={`contrasena-${usuario.id}`}
                    type="password"
                    autoComplete="new-password"
                    {...form.register("contrasena")}
                  />
                  <Button type="submit" variant="secondary" disabled={restablecer.isPending}>
                    Restablecer
                  </Button>
                </div>
                <FieldError errors={[form.formState.errors.contrasena]} />
              </Field>
            </form>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setAbierto(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NuevoUsuario({ roles }: { roles: { id: number; nombre: string }[] }) {
  const cliente = useQueryClient();
  const form = useForm<z.input<typeof UsuarioNuevo>, unknown, z.output<typeof UsuarioNuevo>>({
    resolver: zodResolver(UsuarioNuevo),
    defaultValues: { nombre: "", usuario: "", contrasena: "", rolId: 0 },
  });
  const crear = useMutation({
    mutationFn: (datos: z.output<typeof UsuarioNuevo>) => leer(api.acceso.usuarios.$post({ json: datos })),
    onSuccess: async () => {
      form.reset();
      await cliente.invalidateQueries({ queryKey: ["usuarios"] });
      toast.success("Usuario creado");
    },
  });
  const errores = form.formState.errors;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nuevo usuario</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => crear.mutate(d))(e)} noValidate>
          <FieldGroup>
            {crear.error && (
              <Alert variant="destructive">
                <AlertDescription>{crear.error.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="nombre">Nombre</FieldLabel>
              <Input id="nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.usuario)}>
              <FieldLabel htmlFor="nuevo-usuario">Usuario</FieldLabel>
              <Input id="nuevo-usuario" autoComplete="off" {...form.register("usuario")} />
              <FieldError errors={[errores.usuario]} />
            </Field>
            <Field data-invalid={Boolean(errores.contrasena)}>
              <FieldLabel htmlFor="nueva-contrasena">Contraseña inicial</FieldLabel>
              <Input
                id="nueva-contrasena"
                type="password"
                autoComplete="new-password"
                {...form.register("contrasena")}
              />
              <FieldError errors={[errores.contrasena]} />
            </Field>
            <Field data-invalid={Boolean(errores.rolId)}>
              <FieldLabel htmlFor="rol">Rol</FieldLabel>
              <NativeSelect id="rol" {...form.register("rolId", { valueAsNumber: true })}>
                <NativeSelectOption value={0}>Elige un rol…</NativeSelectOption>
                {roles.map((r) => (
                  <NativeSelectOption key={r.id} value={r.id}>
                    {r.nombre}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[errores.rolId]} />
            </Field>
            <Button type="submit" disabled={crear.isPending}>
              Crear usuario
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
