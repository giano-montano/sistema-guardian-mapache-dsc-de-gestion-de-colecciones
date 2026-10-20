// Administración de usuarios (RF-51, RF-53): lista, alta con rol, activar o desactivar y cambiar el rol.
// PROTOTIPO DE ARQUITECTURA: faltan editar el nombre, restablecer la contraseña (RF-51) y editar roles (RF-52).
import { zodResolver } from "@hookform/resolvers/zod";
import { UsuarioNuevo } from "@matp/esquemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-3">
        <h1 className="font-heading text-xl font-semibold">Usuarios</h1>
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
                  <TableCell className="text-right">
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
