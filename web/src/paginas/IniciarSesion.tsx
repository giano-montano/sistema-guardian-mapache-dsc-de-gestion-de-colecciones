// Inicio de sesión con usuario y contraseña (RF-50). Lo resuelve BetterAuth; la SPA solo muestra el formulario.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/sesion";

const Credenciales = z.object({
  usuario: z.string().trim().min(1, "Escribe tu usuario"),
  contrasena: z.string().min(1, "Escribe tu contraseña"),
});

export function IniciarSesion() {
  const navegar = useNavigate();
  const desde = (useLocation().state as { desde?: string } | null)?.desde ?? "/piezas";
  const cliente = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(Credenciales), defaultValues: { usuario: "", contrasena: "" } });

  const enviar = form.handleSubmit(async ({ usuario, contrasena }) => {
    setError(null);
    const { error } = await authClient.signIn.username({ username: usuario, password: contrasena });
    if (error) {
      setError(
        error.status === 429
          ? "Demasiados intentos. Espera unos segundos."
          : error.status === 403
            ? "Tu usuario está desactivado."
            : "Usuario o contraseña incorrectos.",
      );
      return;
    }
    // Se descarta la sesión en caché («sin sesión»): el marco la vuelve a pedir al montarse.
    cliente.removeQueries({ queryKey: ["sesion"] });
    void navegar(desde, { replace: true });
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Colecciones MATP</CardTitle>
          <p className="text-sm text-muted-foreground">Museo de Artes y Tradiciones Populares</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void enviar(e)} noValidate>
            <FieldGroup>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Field data-invalid={Boolean(form.formState.errors.usuario)}>
                <FieldLabel htmlFor="usuario">Usuario</FieldLabel>
                <Input id="usuario" autoComplete="username" autoFocus {...form.register("usuario")} />
                <FieldError errors={[form.formState.errors.usuario]} />
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.contrasena)}>
                <FieldLabel htmlFor="contrasena">Contraseña</FieldLabel>
                <Input
                  id="contrasena"
                  type="password"
                  autoComplete="current-password"
                  {...form.register("contrasena")}
                />
                <FieldError errors={[form.formState.errors.contrasena]} />
              </Field>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Ingresando…" : "Ingresar"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
