// Inicio de sesión con usuario y contraseña (RF-50). Lo resuelve BetterAuth; la SPA solo muestra el formulario.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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

  // Dos paneles en pantallas anchas: el nombre del museo sobre el verde pino y el formulario. En un teléfono, solo el
  // formulario con el nombre arriba.
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <p className="font-heading text-sm font-semibold">Colecciones MATP</p>
        <div className="max-w-md space-y-3">
          <p className="font-heading text-4xl leading-tight font-semibold text-balance">
            Museo de Artes y Tradiciones Populares
          </p>
          <p className="text-lg text-primary-foreground/90">«Luis Repetto Málaga»</p>
          <p className="text-primary-foreground/80">
            Catálogo, fichas, fotografías y reportes de las colecciones del museo.
          </p>
        </div>
        <p className="text-sm text-primary-foreground/70">Instituto Riva-Agüero · PUCP</p>
      </section>

      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1">
            <h1 className="font-heading text-2xl font-semibold">Ingresa a tu cuenta</h1>
            <p className="text-sm text-muted-foreground lg:hidden">
              Colecciones MATP · Museo de Artes y Tradiciones Populares
            </p>
          </div>
          <form onSubmit={(e) => void enviar(e)} noValidate>
            <FieldGroup>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Field data-invalid={Boolean(form.formState.errors.usuario)}>
                <FieldLabel htmlFor="usuario">Usuario</FieldLabel>
                <Input
                  id="usuario"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  className="h-10"
                  {...form.register("usuario")}
                />
                <FieldError errors={[form.formState.errors.usuario]} />
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.contrasena)}>
                <FieldLabel htmlFor="contrasena">Contraseña</FieldLabel>
                <Input
                  id="contrasena"
                  type="password"
                  autoComplete="current-password"
                  className="h-10"
                  {...form.register("contrasena")}
                />
                <FieldError errors={[form.formState.errors.contrasena]} />
              </Field>
              <Button type="submit" size="lg" className="h-10" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Ingresando…" : "Ingresar"}
              </Button>
            </FieldGroup>
          </form>
        </div>
      </main>
    </div>
  );
}
