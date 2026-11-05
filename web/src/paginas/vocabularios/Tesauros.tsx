// Tesauros (RF-15), sus términos jerárquicos (RF-16, RF-20) y la importación desde archivo (RF-17). La jerarquía se carga por niveles: un tesauro externo
// puede tener miles de términos.
import { useState, type KeyboardEvent } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { TerminoDatos, TesauroDatos } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import { CLAVES, ErrorDe, useAlGuardar, useTesauros } from "@/componentes/comunes";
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
import { ImportarTesauro } from "./ImportarTesauro";
import { cn } from "@/lib/utils";

type Tesauro = NonNullable<ReturnType<typeof useTesauros>["data"]>[number];
type Termino = Awaited<ReturnType<typeof leerNivel>>[number];

const leerNivel = (tesauroId: number, padreId?: number) =>
  leer(
    api.vocabularios.tesauros[":id"].terminos.$get({
      param: { id: String(tesauroId) },
      query: padreId ? { padreId: String(padreId) } : {},
    }),
  );

export function Tesauros() {
  const { puede } = useSesion();
  const tesauros = useTesauros();
  const [params, setParams] = useSearchParams();
  const elegido = tesauros.data?.find((t) => String(t.id) === params.get("tesauro")) ?? tesauros.data?.[0];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">Elige un tesauro para ver sus términos.</p>
          {puede("configuracion:crear") && <FormularioTesauro />}
        </div>
        <ErrorDe error={tesauros.error} />
        {tesauros.data?.length === 0 && (
          <p className="rounded-md border p-4 text-sm text-muted-foreground">
            Todavía no hay tesauros. Los que use el museo se crean aquí (P-03).
          </p>
        )}
        <ul className="space-y-1">
          {tesauros.data?.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setParams({ tesauro: String(t.id) })}
                className={cn(
                  "w-full rounded-md border px-3 py-2 text-left text-sm",
                  t.id === elegido?.id ? "border-primary bg-muted" : "hover:bg-muted/50",
                  !t.activo && "opacity-60",
                )}
              >
                <span className="font-medium">{t.nombre}</span> {!t.activo && <Badge variant="outline">Inactivo</Badge>}
                <span className="block text-xs text-muted-foreground">
                  {t.fuente === "propio" ? "Propio" : "Externo"}
                  {t.version && ` · versión ${t.version}`} · {t.terminos} términos
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {elegido && <DetalleTesauro key={elegido.id} tesauro={elegido} />}
    </div>
  );
}

function DetalleTesauro({ tesauro }: { tesauro: Tesauro }) {
  const { puede } = useSesion();
  const alGuardar = useAlGuardar(CLAVES.tesauros);
  const activar = useMutation({
    mutationFn: (activo: boolean) =>
      leer(api.vocabularios.tesauros[":id"].estado.$post({ param: { id: String(tesauro.id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{tesauro.nombre}</CardTitle>
        <div className="flex flex-wrap gap-1">
          {puede("configuracion:crear") && <FormularioTermino tesauroId={tesauro.id} padre={null} />}
          {puede("configuracion:crear") && tesauro.activo && (
            <ImportarTesauro tesauroId={tesauro.id} nombre={tesauro.nombre} />
          )}
          {puede("configuracion:editar") && (
            <>
              <FormularioTesauro tesauro={tesauro} />
              <Button variant="ghost" size="sm" onClick={() => activar.mutate(!tesauro.activo)}>
                {tesauro.activo ? "Desactivar" : "Activar"}
              </Button>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <NivelTerminos tesauroId={tesauro.id} />
      </CardContent>
    </Card>
  );
}

/** Un nivel de la jerarquía. Cada término con específicos se abre para cargar el nivel siguiente. */
function NivelTerminos({ tesauroId, padre }: { tesauroId: number; padre?: Termino }) {
  const nivel = useQuery({
    queryKey: [CLAVES.terminos, tesauroId, padre?.id ?? null],
    queryFn: () => leerNivel(tesauroId, padre?.id),
  });
  if (nivel.error) return <ErrorDe error={nivel.error} />;
  if (!nivel.data) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  if (!nivel.data.length && !padre)
    return <p className="text-sm text-muted-foreground">Este tesauro todavía no tiene términos.</p>;
  return (
    <ul className={cn("space-y-1", padre && "ml-5 border-l pl-3")}>
      {nivel.data.map((t) => (
        <FilaTermino key={t.id} tesauroId={tesauroId} termino={t} padre={padre} />
      ))}
    </ul>
  );
}

function FilaTermino({ tesauroId, termino: t, padre }: { tesauroId: number; termino: Termino; padre?: Termino }) {
  const { puede } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.terminos, CLAVES.tesauros);
  const activar = useMutation({
    mutationFn: () =>
      leer(api.vocabularios.terminos[":id"].estado.$post({ param: { id: String(t.id) }, json: { activo: !t.activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  const eliminar = useMutation({
    mutationFn: () => leer(api.vocabularios.terminos[":id"].$delete({ param: { id: String(t.id) } })),
    onSuccess: () => alGuardar("Término eliminado"),
    onError: (e) => toast.error(e.message),
  });

  return (
    <li>
      <div className={cn("flex flex-wrap items-center gap-2 py-1 text-sm", !t.activo && "opacity-60")}>
        <button
          type="button"
          className="w-5 text-muted-foreground disabled:invisible"
          disabled={!t.especificos}
          aria-label={abierto ? `Cerrar ${t.etiqueta}` : `Abrir ${t.etiqueta}`}
          onClick={() => setAbierto(!abierto)}
        >
          {abierto ? "▾" : "▸"}
        </button>
        <span className="font-medium">{t.etiqueta}</span>
        {t.sinonimos.map((s) => (
          <Badge key={s} variant="outline" title="Sinónimo">
            {s}
          </Badge>
        ))}
        {!t.activo && <Badge variant="outline">Inactivo</Badge>}
        {t.enUso > 0 && <span className="text-xs text-muted-foreground">{t.enUso} pieza(s)</span>}
        {t.codigoOrigen && <span className="font-mono text-xs text-muted-foreground">{t.codigoOrigen}</span>}
        <span className="ml-auto flex gap-1">
          {puede("configuracion:crear") && <FormularioTermino tesauroId={tesauroId} padre={t} />}
          {puede("configuracion:editar") && (
            <>
              <FormularioTermino tesauroId={tesauroId} termino={t} padre={padre} />
              <Button variant="ghost" size="sm" disabled={activar.isPending} onClick={() => activar.mutate()}>
                {t.activo ? "Desactivar" : "Activar"}
              </Button>
              {t.enUso === 0 && t.especificos === 0 && (
                <Button variant="ghost" size="sm" disabled={eliminar.isPending} onClick={() => eliminar.mutate()}>
                  Eliminar
                </Button>
              )}
            </>
          )}
        </span>
      </div>
      {t.notaAlcance && <p className="ml-7 text-xs text-muted-foreground">{t.notaAlcance}</p>}
      {abierto && <NivelTerminos tesauroId={tesauroId} padre={t} />}
    </li>
  );
}

function FormularioTesauro({ tesauro }: { tesauro?: Tesauro }) {
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.tesauros);
  const form = useForm<z.input<typeof TesauroDatos>, unknown, z.output<typeof TesauroDatos>>({
    resolver: zodResolver(TesauroDatos),
    values: { nombre: tesauro?.nombre ?? "", fuente: tesauro?.fuente ?? "propio", version: tesauro?.version ?? "" },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof TesauroDatos>) => {
      if (tesauro)
        await leer(api.vocabularios.tesauros[":id"].$put({ param: { id: String(tesauro.id) }, json: datos }));
      else await leer(api.vocabularios.tesauros.$post({ json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      if (!tesauro) form.reset();
      await alGuardar(tesauro ? "Tesauro guardado" : "Tesauro creado");
    },
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={tesauro ? "outline" : "default"} size="sm">
          {tesauro ? "Editar tesauro" : "Nuevo tesauro"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{tesauro ? `Tesauro «${tesauro.nombre}»` : "Nuevo tesauro"}</DialogTitle>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="tesauro-nombre">Nombre</FieldLabel>
              <Input id="tesauro-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.fuente)}>
              <FieldLabel htmlFor="tesauro-fuente">Fuente</FieldLabel>
              <NativeSelect id="tesauro-fuente" {...form.register("fuente")}>
                <NativeSelectOption value="propio">Propio del museo</NativeSelectOption>
                <NativeSelectOption value="externo">Externo (por ejemplo, el TAA)</NativeSelectOption>
              </NativeSelect>
              <FieldError errors={[errores.fuente]} />
            </Field>
            <Field data-invalid={Boolean(errores.version)}>
              <FieldLabel htmlFor="tesauro-version">Versión</FieldLabel>
              <Input id="tesauro-version" {...form.register("version")} />
              <FieldError errors={[errores.version]} />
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

/**
 * Crea un término (de primer nivel o, con `padre`, específico de él) o, con `termino`, lo edita; al editar, `padre`
 * es su genérico actual.
 */
function FormularioTermino({
  tesauroId,
  padre,
  termino,
}: {
  tesauroId: number;
  padre?: Termino | null;
  termino?: Termino;
}) {
  const [abierto, setAbierto] = useState(false);
  const [generico, setGenerico] = useState<TerminoElegido | null>(null);
  const alGuardar = useAlGuardar(CLAVES.terminos, CLAVES.tesauros);
  const form = useForm<z.input<typeof TerminoDatos>, unknown, z.output<typeof TerminoDatos>>({
    resolver: zodResolver(TerminoDatos),
    values: {
      etiqueta: termino?.etiqueta ?? "",
      padreId: padre?.id ?? null,
      notaAlcance: termino?.notaAlcance ?? "",
      codigoOrigen: termino?.codigoOrigen ?? "",
      sinonimos: termino?.sinonimos ?? [],
    },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof TerminoDatos>) => {
      if (termino)
        await leer(api.vocabularios.terminos[":id"].$put({ param: { id: String(termino.id) }, json: datos }));
      else
        await leer(api.vocabularios.tesauros[":id"].terminos.$post({ param: { id: String(tesauroId) }, json: datos }));
    },
    onSuccess: async () => {
      setAbierto(false);
      setGenerico(null);
      if (!termino) form.reset();
      await alGuardar(termino ? "Término guardado" : "Término agregado");
    },
  });
  const errores = form.formState.errors;
  const titulo = termino
    ? `Término «${termino.etiqueta}»`
    : padre
      ? `Término específico de «${padre.etiqueta}»`
      : "Término de primer nivel";

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant={termino ? "ghost" : "outline"} size="sm">
          {termino ? "Editar" : padre ? "Específico" : "Nuevo término"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            {termino && (
              <DialogDescription>
                Los cambios se ven en las {termino.enUso} pieza(s) que lo usan, porque guardan el término y no su texto.
              </DialogDescription>
            )}
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.etiqueta)}>
              <FieldLabel htmlFor="termino-etiqueta">Término preferido</FieldLabel>
              <Input id="termino-etiqueta" {...form.register("etiqueta")} />
              <FieldError errors={[errores.etiqueta]} />
            </Field>
            <Field data-invalid={Boolean(errores.sinonimos)}>
              <FieldLabel>Sinónimos o términos no preferidos</FieldLabel>
              <Controller
                control={form.control}
                name="sinonimos"
                render={({ field }) => <ListaDeTextos valores={field.value} onCambiar={field.onChange} />}
              />
              <FieldError errors={[errores.sinonimos]} />
            </Field>
            {termino && (
              <Field data-invalid={Boolean(errores.padreId)}>
                <FieldLabel>Término genérico</FieldLabel>
                <Controller
                  control={form.control}
                  name="padreId"
                  render={({ field }) =>
                    field.value === null ? (
                      <BuscadorTermino
                        tesauroId={tesauroId}
                        conInactivos
                        excluir={[termino.id]}
                        etiqueta="Buscar el término genérico"
                        elegido={null}
                        onElegir={(t) => {
                          setGenerico(t);
                          field.onChange(t?.id ?? null);
                        }}
                      />
                    ) : (
                      <div className="flex items-center gap-2 text-sm">
                        <span>{generico?.etiqueta ?? padre?.etiqueta}</span>
                        <button type="button" className="underline" onClick={() => field.onChange(null)}>
                          Quitar o cambiar
                        </button>
                      </div>
                    )
                  }
                />
                <FieldDescription>Sin genérico, el término queda en el primer nivel.</FieldDescription>
                <FieldError errors={[errores.padreId]} />
              </Field>
            )}
            <Field data-invalid={Boolean(errores.notaAlcance)}>
              <FieldLabel htmlFor="termino-nota">Nota de alcance</FieldLabel>
              <Textarea id="termino-nota" rows={2} {...form.register("notaAlcance")} />
              <FieldError errors={[errores.notaAlcance]} />
            </Field>
            <Field data-invalid={Boolean(errores.codigoOrigen)}>
              <FieldLabel htmlFor="termino-codigo">Código o URI de origen</FieldLabel>
              <Input
                id="termino-codigo"
                placeholder="Solo si viene de un tesauro externo"
                {...form.register("codigoOrigen")}
              />
              <FieldError errors={[errores.codigoOrigen]} />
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

/** Edita una lista de textos: se agrega con Enter y se quita con la ×. */
function ListaDeTextos({ valores, onCambiar }: { valores: string[]; onCambiar: (v: string[]) => void }) {
  const [texto, setTexto] = useState("");
  const agregar = () => {
    const limpio = texto.trim();
    if (limpio && !valores.includes(limpio)) onCambiar([...valores, limpio]);
    setTexto("");
  };
  const alPresionar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    agregar();
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {valores.map((v) => (
          <Badge key={v} variant="secondary" className="gap-1">
            {v}
            <button type="button" aria-label={`Quitar ${v}`} onClick={() => onCambiar(valores.filter((x) => x !== v))}>
              ×
            </button>
          </Badge>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          aria-label="Nuevo sinónimo"
          placeholder="Escribe y presiona Enter"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={alPresionar}
        />
        <Button type="button" variant="outline" onClick={agregar}>
          Agregar
        </Button>
      </div>
    </div>
  );
}
