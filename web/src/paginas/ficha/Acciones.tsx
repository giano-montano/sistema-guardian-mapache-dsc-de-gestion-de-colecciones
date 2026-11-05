// Las acciones de la ficha que tienen su propio flujo: identificadores (RF-03 a RF-05), estado con motivo (RF-22,
// RF-23), curación (RF-40), baja y restauración (RF-13). Cada una se ofrece solo con su permiso; la API lo verifica.
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Baja,
  ETIQUETAS_REVISION,
  EstadoCambio,
  IdentificadorCambio,
  IdentificadorCorreccion,
  REVISIONES,
} from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import {
  CLAVES,
  ErrorDe,
  fecha,
  useAlGuardar,
  useCampos,
  useDiccionarios,
  useUbicaciones,
} from "@/componentes/comunes";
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import type { DatosDeFicha } from "../FichaPieza";

const useRefrescar = () => useAlGuardar(CLAVES.pieza, CLAVES.piezas);

// ---------------------------------------------------------------- identificadores (RF-03 a RF-05)

export function Identificadores({ ficha, editable }: { ficha: DatosDeFicha; editable: boolean }) {
  const { puede } = useSesion();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Identificadores</CardTitle>
        {editable && <AgregarIdentificador piezaId={ficha.id} />}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {!ficha.identificadores.length && (
          <p className="text-muted-foreground">Sin identificadores: pendiente de asignación de código.</p>
        )}
        {ficha.identificadores.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="text-muted-foreground">{i.tipo}:</span>{" "}
              <span className="font-medium">{i.valorOriginal}</span>
              {i.inmutable && (
                <Badge variant="outline" className="ml-1">
                  Inmutable
                </Badge>
              )}
            </span>
            {editable &&
              (i.inmutable ? (
                puede("piezas:aprobar") && <CambiarIdentificador piezaId={ficha.id} identificador={i} correccion />
              ) : (
                <CambiarIdentificador piezaId={ficha.id} identificador={i} />
              ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function AgregarIdentificador({ piezaId }: { piezaId: number }) {
  const [abierto, setAbierto] = useState(false);
  const refrescar = useRefrescar();
  const tipos = useQuery({
    queryKey: [CLAVES.tipos],
    queryFn: () => leer(api.configuracion["tipos-identificador"].$get()),
  });
  const form = useForm<{ tipoId: number; valor: string }>({ defaultValues: { tipoId: 0, valor: "" } });
  const agregar = useMutation({
    mutationFn: (d: { tipoId: number; valor: string }) =>
      leer(api.piezas[":id"].identificadores.$post({ param: { id: String(piezaId) }, json: d })),
    onSuccess: async ({ valor }) => {
      setAbierto(false);
      form.reset();
      await refrescar(`Identificador ${valor} asignado`);
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Agregar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => agregar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Agregar identificador</DialogTitle>
            <DialogDescription>Los identificadores que ya tiene la pieza no cambian.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={agregar.error} />
            <Field>
              <FieldLabel htmlFor="nuevo-tipo">Tipo</FieldLabel>
              <NativeSelect id="nuevo-tipo" {...form.register("tipoId", { valueAsNumber: true })}>
                <NativeSelectOption value={0}>Elige el tipo…</NativeSelectOption>
                {tipos.data?.map((t) => (
                  <NativeSelectOption key={t.id} value={t.id}>
                    {t.nombre}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="nuevo-valor">Código</FieldLabel>
              <Input id="nuevo-valor" {...form.register("valor")} />
              <FieldDescription>En un tipo correlativo, déjalo vacío y se asigna el siguiente.</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={agregar.isPending}>
              Asignar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Edita un identificador; si es inmutable, es la corrección por excepción, con motivo (RF-05). */
function CambiarIdentificador({
  piezaId,
  identificador,
  correccion = false,
}: {
  piezaId: number;
  identificador: DatosDeFicha["identificadores"][number];
  correccion?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const refrescar = useRefrescar();
  // Sin corrección por excepción, el motivo no se pide.
  const esquema = correccion ? IdentificadorCorreccion : IdentificadorCambio.extend({ motivo: z.string() });
  const form = useForm<z.input<typeof IdentificadorCorreccion>, unknown, z.output<typeof IdentificadorCorreccion>>({
    resolver: zodResolver(esquema),
    values: { valor: identificador.valorOriginal, motivo: "" },
  });
  const param = { id: String(piezaId), identificadorId: String(identificador.id) };
  const guardar = useMutation({
    mutationFn: async (d: z.output<typeof IdentificadorCorreccion>) => {
      if (correccion)
        await leer(api.piezas[":id"].identificadores[":identificadorId"].correccion.$post({ param, json: d }));
      else await leer(api.piezas[":id"].identificadores[":identificadorId"].$put({ param, json: { valor: d.valor } }));
    },
    onSuccess: async () => {
      setAbierto(false);
      await refrescar(correccion ? "Identificador corregido" : "Identificador guardado");
    },
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          {correccion ? "Corregir" : "Editar"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>
              {correccion ? "Corrección por excepción" : "Editar"} de {identificador.tipo}
            </DialogTitle>
            {correccion && (
              <DialogDescription>
                Es inmutable: el cambio queda en la auditoría con el valor anterior, el nuevo y el motivo.
              </DialogDescription>
            )}
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.valor)}>
              <FieldLabel htmlFor="identificador-valor">Código</FieldLabel>
              <Input id="identificador-valor" {...form.register("valor")} />
              <FieldError errors={[errores.valor]} />
            </Field>
            {correccion && (
              <Field data-invalid={Boolean(errores.motivo)}>
                <FieldLabel htmlFor="identificador-motivo">Motivo</FieldLabel>
                <Textarea id="identificador-motivo" {...form.register("motivo")} />
                <FieldError errors={[errores.motivo]} />
              </Field>
            )}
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

// ---------------------------------------------------------------- estado (RF-22, RF-23)

export function CambiarEstado({ ficha, editable }: { ficha: DatosDeFicha; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const refrescar = useRefrescar();
  const campos = useCampos();
  const diccionarios = useDiccionarios();
  const diccionarioId = campos.data?.find((c) => c.clave === "estado")?.diccionarioId;
  const estados = diccionarios.data?.find((d) => d.id === diccionarioId)?.valores.filter((v) => v.activo) ?? [];
  const form = useForm<z.input<typeof EstadoCambio>, unknown, z.output<typeof EstadoCambio>>({
    resolver: zodResolver(EstadoCambio),
    defaultValues: { estadoId: 0, motivo: "" },
  });
  const cambiar = useMutation({
    mutationFn: (d: z.output<typeof EstadoCambio>) =>
      leer(api.piezas[":id"].estado.$post({ param: { id: String(ficha.id) }, json: d })),
    onSuccess: async () => {
      setAbierto(false);
      form.reset();
      await refrescar("Estado cambiado");
    },
  });
  const errores = form.formState.errors;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Estado</CardTitle>
        {editable && (
          <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                Cambiar
              </Button>
            </DialogTrigger>
            <DialogContent>
              <form onSubmit={(e) => void form.handleSubmit((d) => cambiar.mutate(d))(e)} noValidate>
                <DialogHeader>
                  <DialogTitle>Cambiar el estado</DialogTitle>
                  <DialogDescription>El cambio queda en el historial de la pieza con su motivo.</DialogDescription>
                </DialogHeader>
                <FieldGroup className="my-4">
                  <ErrorDe error={cambiar.error} />
                  <Field data-invalid={Boolean(errores.estadoId)}>
                    <FieldLabel htmlFor="estado-nuevo">Estado nuevo</FieldLabel>
                    <NativeSelect id="estado-nuevo" {...form.register("estadoId", { valueAsNumber: true })}>
                      <NativeSelectOption value={0}>Elige el estado…</NativeSelectOption>
                      {estados.map((v) => (
                        <NativeSelectOption key={v.id} value={v.id} disabled={v.id === ficha.estado?.id}>
                          {v.etiqueta}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldError errors={[errores.estadoId]} />
                  </Field>
                  <Field data-invalid={Boolean(errores.motivo)}>
                    <FieldLabel htmlFor="estado-motivo">Motivo</FieldLabel>
                    <Textarea id="estado-motivo" {...form.register("motivo")} />
                    <FieldError errors={[errores.motivo]} />
                  </Field>
                </FieldGroup>
                <DialogFooter>
                  <Button type="submit" disabled={cambiar.isPending}>
                    Guardar
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>{ficha.estado?.nombre ?? <span className="text-muted-foreground">Sin estado</span>}</p>
        {ficha.historialEstado.length > 0 && (
          <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
            {ficha.historialEstado.map((h, i) => (
              <li key={i}>
                {fecha(h.en)} · {h.usuario}: {h.anterior ? `${h.anterior} → ` : ""}
                {h.nuevo}. {h.motivo}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- ubicación (RF-25, RF-26)

/** La ubicación actual y su historial. Cambiarla no pide formulario de traslado: el historial se escribe solo. */
export function CambiarUbicacion({ ficha, editable }: { ficha: DatosDeFicha; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [elegida, setElegida] = useState(0);
  const refrescar = useRefrescar();
  const ubicaciones = useUbicaciones();
  const cambiar = useMutation({
    mutationFn: (ubicacionId: number) =>
      leer(api.piezas[":id"].$patch({ param: { id: String(ficha.id) }, json: { ubicacionId } })),
    onSuccess: async () => {
      setAbierto(false);
      await refrescar("Ubicación cambiada");
    },
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Ubicación</CardTitle>
        {editable && (
          <Dialog
            open={abierto}
            onOpenChange={(a) => {
              setAbierto(a);
              if (a) setElegida(ficha.ubicacion?.id ?? 0);
            }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                Cambiar
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Cambiar la ubicación</DialogTitle>
                <DialogDescription>El cambio queda en el historial de la pieza.</DialogDescription>
              </DialogHeader>
              <Field>
                <FieldLabel htmlFor="ubicacion-nueva">Ubicación</FieldLabel>
                <NativeSelect id="ubicacion-nueva" value={elegida} onChange={(e) => setElegida(Number(e.target.value))}>
                  <NativeSelectOption value={0}>Elige la ubicación…</NativeSelectOption>
                  {ubicaciones.data
                    ?.filter((u) => u.activo || u.id === ficha.ubicacion?.id)
                    .map((u) => (
                      <NativeSelectOption key={u.id} value={u.id}>
                        {u.ruta}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </Field>
              <ErrorDe error={cambiar.error} />
              <DialogFooter>
                <Button
                  disabled={!elegida || elegida === ficha.ubicacion?.id || cambiar.isPending}
                  onClick={() => cambiar.mutate(elegida)}
                >
                  Guardar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>{ficha.ubicacion?.nombre ?? <span className="text-muted-foreground">Sin ubicación</span>}</p>
        {ficha.historialUbicacion.length > 0 && (
          <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
            {ficha.historialUbicacion.map((h, i) => (
              <li key={i}>
                {fecha(h.en)} · {h.usuario}: {h.anterior ? `${h.anterior} → ` : ""}
                {h.nuevo}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- curación (RF-40)

export function Curacion({ ficha }: { ficha: DatosDeFicha }) {
  const { puede } = useSesion();
  const refrescar = useRefrescar();
  const cambiar = useMutation({
    mutationFn: (revision: (typeof REVISIONES)[number]) =>
      leer(api.piezas[":id"].revision.$post({ param: { id: String(ficha.id) }, json: { revision } })),
    onSuccess: () => refrescar("Revisión actualizada"),
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Curación</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          {ficha.revision && ETIQUETAS_REVISION[ficha.revision]}
          {ficha.validadoEn && ` por ${ficha.validadoPor}, ${fecha(ficha.validadoEn)}`}
        </p>
        {puede("piezas:aprobar") && !ficha.bajaEn && (
          <div className="flex flex-wrap gap-2">
            {REVISIONES.filter((r) => r !== ficha.revision).map((r) => (
              <Button
                key={r}
                variant="outline"
                size="sm"
                disabled={cambiar.isPending}
                onClick={() => cambiar.mutate(r)}
              >
                Pasar a {ETIQUETAS_REVISION[r].toLowerCase()}
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- baja y restauración (RF-13)

export function DarDeBaja({ id }: { id: string }) {
  const [abierto, setAbierto] = useState(false);
  const refrescar = useRefrescar();
  const form = useForm({ resolver: zodResolver(Baja), defaultValues: { motivo: "" } });
  const baja = useMutation({
    mutationFn: (datos: z.output<typeof Baja>) => leer(api.piezas[":id"].baja.$post({ param: { id }, json: datos })),
    onSuccess: async () => {
      setAbierto(false);
      await refrescar("Pieza dada de baja");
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
            <ErrorDe error={baja.error} />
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

export function Restaurar({ id }: { id: string }) {
  const refrescar = useRefrescar();
  const restaurar = useMutation({
    mutationFn: () => leer(api.piezas[":id"].restaurar.$post({ param: { id } })),
    onSuccess: () => refrescar("Pieza restaurada"),
    onError: (e) => toast.error(e.message),
  });
  return (
    <Button variant="outline" className="w-full" disabled={restaurar.isPending} onClick={() => restaurar.mutate()}>
      Restaurar la pieza
    </Button>
  );
}
