// Fotografías (RF-10) y documentos (RF-11) de la pieza. El archivo va directo del navegador al bucket con una URL
// prefirmada (A-03) y después se registra en la API. Las URL de lectura vencen pronto: se piden de nuevo antes. Las fotos se
// pueden soltar sobre la zona de la pestaña y se ven en grande en un visor.
import { type FormEvent, useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Retiro, TIPOS_ADJUNTO } from "@matp/esquemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, ImagePlus, Rotate3d, Star } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { CLAVES, ErrorDe, fecha, useAlGuardar, useDiccionarios } from "@/componentes/comunes";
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
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { Giro360 } from "@/componentes/Giro360";
import { VisorFoto } from "@/componentes/VisorFoto";
import { miniatura, subirAlBucket, tamanoLegible } from "@/lib/subir";
import { cn } from "@/lib/utils";

const CLAVE = "adjuntos";
/** Con menos fotos no hay vuelta que dar. */
const MINIMO_PARA_GIRAR = 3;

export function useAdjuntos(piezaId: number, activa = true) {
  return useQuery({
    enabled: activa,
    queryKey: [CLAVE, piezaId],
    queryFn: () => leer(api.adjuntos.piezas[":id"].$get({ param: { id: String(piezaId) } })),
    // Las URL prefirmadas vencen: se renuevan un minuto antes.
    refetchInterval: (q) => Math.max(30, (q.state.data?.vigencia ?? 300) - 60) * 1000,
  });
}

/** Los valores activos de un diccionario, por su clave técnica. */
function useValores(clave: string) {
  const diccionarios = useDiccionarios();
  return diccionarios.data?.find((d) => d.clave === clave)?.valores.filter((v) => v.activo) ?? [];
}

/** Pide la URL firmada, sube el archivo (y la miniatura) al bucket y registra la referencia. */
async function adjuntar(
  piezaId: number,
  clase: "foto" | "documento",
  archivo: File,
  extra: { tipoId?: number | null; fecha?: string | null; descripcion?: string } = {},
) {
  const param = { id: String(piezaId) };
  const mini = clase === "foto" ? await miniatura(archivo) : null;
  const firmada = await leer(
    api.adjuntos.piezas[":id"].subidas.$post({
      param,
      json: { clase, tipoContenido: archivo.type, bytes: archivo.size, ...(mini && { bytesMiniatura: mini.size }) },
    }),
  );
  await subirAlBucket(firmada, archivo);
  if (mini && firmada.miniatura) await subirAlBucket(firmada.miniatura, mini);
  await leer(
    api.adjuntos.piezas[":id"].$post({
      param,
      json: {
        clase,
        clave: firmada.clave,
        conMiniatura: Boolean(mini && firmada.miniatura),
        nombreArchivo: archivo.name,
        tipoContenido: archivo.type,
        bytes: archivo.size,
        ...extra,
      },
    }),
  );
}

// ---------------------------------------------------------------- fotografías (RF-10)

export function Fotos({ piezaId, editable }: { piezaId: number; editable: boolean }) {
  const adjuntos = useAdjuntos(piezaId);
  const vistas = useValores("tipo_vista");
  // Con los listados: la imagen principal y los contadores de «sin fotografías» cambian.
  const alGuardar = useAlGuardar(CLAVE, CLAVES.piezas);
  const cliente = useQueryClient();
  const [progreso, setProgreso] = useState<string | null>(null);
  const [encima, setEncima] = useState(false);
  const [visor, setVisor] = useState<number | null>(null);
  const [giro, setGiro] = useState(false);
  const param = { id: String(piezaId) };
  const fotos = adjuntos.data?.fotos ?? [];

  const subir = useMutation({
    mutationFn: async (archivos: File[]) => {
      for (const [i, archivo] of archivos.entries()) {
        setProgreso(`Subiendo ${i + 1} de ${archivos.length}…`);
        try {
          await adjuntar(piezaId, "foto", archivo);
        } catch (e) {
          // Las anteriores ya quedaron registradas: se dice cuántas, para que no se suban dos veces.
          const guardadas = i ? ` Se guardaron ${i} de ${archivos.length} fotos.` : "";
          throw new Error(`«${archivo.name}»: ${(e as Error).message}.${guardadas}`, { cause: e });
        }
      }
    },
    onSettled: () => setProgreso(null),
    onSuccess: (_, archivos) =>
      alGuardar(archivos.length === 1 ? "Foto agregada" : `${archivos.length} fotos agregadas`),
    onError: async (e) => {
      toast.error(e.message);
      await cliente.invalidateQueries({ queryKey: [CLAVE, piezaId] });
      await cliente.invalidateQueries({ queryKey: [CLAVES.piezas] });
    },
  });
  const ordenar = useMutation({
    mutationFn: (ids: number[]) => leer(api.adjuntos.piezas[":id"].orden.$put({ param, json: { ids } })),
    onSuccess: () => alGuardar("Orden guardado"),
    onError: (e) => toast.error(e.message),
  });
  const principal = useMutation({
    mutationFn: (adjuntoId: number) =>
      leer(
        api.adjuntos.piezas[":id"][":adjuntoId"].principal.$post({ param: { ...param, adjuntoId: String(adjuntoId) } }),
      ),
    onSuccess: () => alGuardar("Imagen principal elegida"),
    onError: (e) => toast.error(e.message),
  });
  const vista = useMutation({
    mutationFn: ({ adjuntoId, tipoId }: { adjuntoId: number; tipoId: number | null }) =>
      leer(
        api.adjuntos.piezas[":id"][":adjuntoId"].$patch({
          param: { ...param, adjuntoId: String(adjuntoId) },
          json: { tipoId },
        }),
      ),
    onSuccess: () => alGuardar("Tipo de vista guardado"),
    onError: (e) => toast.error(e.message),
  });
  const mover = (i: number, paso: -1 | 1) => {
    const ids = fotos.map((f) => f.id);
    [ids[i], ids[i + paso]] = [ids[i + paso]!, ids[i]!];
    ordenar.mutate(ids);
  };
  const ocupado = subir.isPending || ordenar.isPending || principal.isPending || vista.isPending;
  const soltar = (archivos: File[]) => {
    const tipos: readonly string[] = TIPOS_ADJUNTO.foto;
    const validos = archivos.filter((a) => tipos.includes(a.type));
    if (validos.length < archivos.length) toast.error("Solo se admiten fotos JPEG, PNG o WebP: el resto no se subió");
    if (validos.length) subir.mutate(validos);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Fotografías</CardTitle>
        <div className="flex flex-wrap justify-end gap-2">
          {fotos.length >= MINIMO_PARA_GIRAR && (
            <Button variant="outline" size="sm" onClick={() => setGiro(true)}>
              <Rotate3d data-icon="inline-start" /> Girar la pieza
            </Button>
          )}
          {editable && (
            <Button variant="outline" size="sm" asChild disabled={subir.isPending}>
              <label className="cursor-pointer">
                {progreso ?? "Agregar fotos"}
                <input
                  type="file"
                  multiple
                  accept={TIPOS_ADJUNTO.foto.join(",")}
                  className="sr-only"
                  disabled={subir.isPending}
                  onChange={(e) => {
                    const archivos = [...(e.target.files ?? [])];
                    e.target.value = "";
                    if (archivos.length) subir.mutate(archivos);
                  }}
                />
              </label>
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <ErrorDe error={adjuntos.error} />
        {editable && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setEncima(true);
            }}
            onDragLeave={() => setEncima(false)}
            onDrop={(e) => {
              e.preventDefault();
              setEncima(false);
              if (!subir.isPending) soltar([...e.dataTransfer.files]);
            }}
            className={cn(
              "mb-4 flex flex-col items-center gap-1 rounded-lg border-2 border-dashed p-6 text-center text-sm text-muted-foreground transition-colors",
              encima && "border-primary bg-secondary text-secondary-foreground",
            )}
          >
            <ImagePlus className="size-6" />
            <p>{progreso ?? "Suelta aquí las fotografías, o usa «Agregar fotos»."}</p>
            <p className="text-xs">JPEG, PNG o WebP. Puedes subir varias a la vez.</p>
          </div>
        )}
        {adjuntos.data && !fotos.length && !editable && (
          <p className="text-sm text-muted-foreground">Sin fotografías.</p>
        )}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {fotos.map((f, i) => (
            <li key={f.id} className="space-y-1 rounded-md border p-2 text-xs">
              <button
                type="button"
                className="block w-full"
                aria-label={`Ver en grande la foto ${i + 1}`}
                onClick={() => setVisor(i)}
              >
                <img
                  src={f.urlMiniatura ?? f.url}
                  alt={f.descripcion ?? `Foto ${i + 1}${f.tipo ? `, vista ${f.tipo}` : ""}`}
                  className="aspect-square w-full rounded object-cover"
                  loading="lazy"
                />
              </button>
              <div className="flex flex-wrap items-center gap-1">
                {f.principal && <Badge>Principal</Badge>}
                {!editable && f.tipo && <span className="text-muted-foreground">{f.tipo}</span>}
              </div>
              {editable && (
                <div className="space-y-1">
                  <NativeSelect
                    aria-label={`Tipo de vista de la foto ${i + 1}`}
                    value={f.tipoId ?? ""}
                    disabled={ocupado}
                    onChange={(e) =>
                      vista.mutate({ adjuntoId: f.id, tipoId: e.target.value === "" ? null : Number(e.target.value) })
                    }
                  >
                    <NativeSelectOption value="">Sin tipo de vista</NativeSelectOption>
                    {vistas.map((v) => (
                      <NativeSelectOption key={v.id} value={v.id}>
                        {v.etiqueta}
                      </NativeSelectOption>
                    ))}
                    {f.tipoId !== null && !vistas.some((v) => v.id === f.tipoId) && (
                      <NativeSelectOption value={f.tipoId}>{f.tipo} (inactivo)</NativeSelectOption>
                    )}
                  </NativeSelect>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Mover antes la foto ${i + 1}`}
                      disabled={ocupado || i === 0}
                      onClick={() => mover(i, -1)}
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Mover después la foto ${i + 1}`}
                      disabled={ocupado || i === fotos.length - 1}
                      onClick={() => mover(i, 1)}
                    >
                      <ArrowRight />
                    </Button>
                    {!f.principal && (
                      <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => principal.mutate(f.id)}>
                        <Star data-icon="inline-start" /> Principal
                      </Button>
                    )}
                    <Retirar piezaId={piezaId} adjuntoId={f.id} nombre={`la foto ${i + 1}`} />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
      <Dialog open={giro} onOpenChange={setGiro}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Girar la pieza</DialogTitle>
            <DialogDescription>
              Sus {fotos.length} fotografías, una tras otra, como una vuelta alrededor.
            </DialogDescription>
          </DialogHeader>
          <Giro360 fotos={fotos} alt="Fotografías de la pieza" />
        </DialogContent>
      </Dialog>
      {visor !== null && fotos[visor] && (
        <Visor fotos={fotos} indice={visor} onCambiar={setVisor} onCerrar={() => setVisor(null)} />
      )}
    </Card>
  );
}

/** La foto original en grande, con las flechas del teclado para pasar a la siguiente. */
function Visor({
  fotos,
  indice,
  onCambiar,
  onCerrar,
}: {
  fotos: { id: number; url: string; tipo: string | null; descripcion: string | null; nombreArchivo: string }[];
  indice: number;
  onCambiar: (i: number) => void;
  onCerrar: () => void;
}) {
  const foto = fotos[indice]!;
  const pasar = (paso: number) => onCambiar((indice + paso + fotos.length) % fotos.length);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") onCambiar((indice - 1 + fotos.length) % fotos.length);
      if (e.key === "ArrowRight") onCambiar((indice + 1) % fotos.length);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [indice, fotos.length, onCambiar]);

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            Foto {indice + 1} de {fotos.length}
            {foto.tipo && ` · ${foto.tipo}`}
          </DialogTitle>
          <DialogDescription>{foto.descripcion ?? foto.nombreArchivo}</DialogDescription>
        </DialogHeader>
        {/* Otra foto: el visor empieza sin acercar. */}
        <VisorFoto key={foto.id} src={foto.url} alt={foto.descripcion ?? `Foto ${indice + 1}`} />
        {fotos.length > 1 && (
          <DialogFooter>
            <Button variant="outline" onClick={() => pasar(-1)}>
              <ChevronLeft data-icon="inline-start" /> Anterior
            </Button>
            <Button variant="outline" onClick={() => pasar(1)}>
              Siguiente <ChevronRight data-icon="inline-end" />
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- documentos (RF-11)

export function Documentos({ piezaId, editable }: { piezaId: number; editable: boolean }) {
  const adjuntos = useAdjuntos(piezaId);
  const documentos = adjuntos.data?.documentos ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Documentos</CardTitle>
        {editable && <NuevoDocumento piezaId={piezaId} />}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <ErrorDe error={adjuntos.error} />
        {adjuntos.data && !documentos.length && <p className="text-muted-foreground">Sin documentos.</p>}
        <ul className="divide-y">
          {documentos.map((d) => (
            <li key={d.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <div>
                <a href={d.url} className="font-medium hover:underline">
                  {d.nombreArchivo}
                </a>
                <p className="text-xs text-muted-foreground">
                  {[d.tipo, d.fecha && new Date(`${d.fecha}T12:00`).toLocaleDateString("es-PE"), tamanoLegible(d.bytes)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {d.descripcion && <p className="text-xs whitespace-pre-line">{d.descripcion}</p>}
                <p className="text-xs text-muted-foreground">
                  Subido por {d.subidoPor}, {fecha(d.subidoEn)}
                </p>
              </div>
              {editable && <Retirar piezaId={piezaId} adjuntoId={d.id} nombre={`«${d.nombreArchivo}»`} />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function NuevoDocumento({ piezaId }: { piezaId: number }) {
  const [abierto, setAbierto] = useState(false);
  const tipos = useValores("tipo_documento");
  const alGuardar = useAlGuardar(CLAVE);
  const subir = useMutation({
    mutationFn: ({
      archivo,
      ...extra
    }: {
      archivo: File;
      tipoId: number | null;
      fecha: string | null;
      descripcion: string;
    }) => adjuntar(piezaId, "documento", archivo, extra),
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar("Documento agregado");
    },
  });
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    const archivo = datos.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return toast.error("Elige el archivo");
    subir.mutate({
      archivo,
      tipoId: datos.get("tipoId") ? Number(datos.get("tipoId")) : null,
      fecha: String(datos.get("fecha") ?? "") || null,
      descripcion: String(datos.get("descripcion") ?? ""),
    });
  };

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Agregar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={enviar} noValidate>
          <DialogHeader>
            <DialogTitle>Agregar un documento</DialogTitle>
            <DialogDescription>Ficha de ingreso, acta, contrato de comodato… en PDF o imagen.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={subir.error} />
            <Field>
              <FieldLabel htmlFor="documento-archivo">Archivo</FieldLabel>
              <Input id="documento-archivo" name="archivo" type="file" accept={TIPOS_ADJUNTO.documento.join(",")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="documento-tipo">Tipo</FieldLabel>
              <NativeSelect id="documento-tipo" name="tipoId" defaultValue="">
                <NativeSelectOption value="">Sin tipo</NativeSelectOption>
                {tipos.map((t) => (
                  <NativeSelectOption key={t.id} value={t.id}>
                    {t.etiqueta}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="documento-fecha">Fecha del documento</FieldLabel>
              <Input id="documento-fecha" name="fecha" type="date" />
            </Field>
            <Field>
              <FieldLabel htmlFor="documento-descripcion">Descripción</FieldLabel>
              <Textarea id="documento-descripcion" name="descripcion" rows={2} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={subir.isPending}>
              {subir.isPending ? "Subiendo…" : "Subir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- retiro

/** Retira una foto o un documento, con motivo: deja de mostrarse, pero el archivo se conserva. */
function Retirar({ piezaId, adjuntoId, nombre }: { piezaId: number; adjuntoId: number; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const alGuardar = useAlGuardar(CLAVE, CLAVES.piezas);
  const form = useForm<z.input<typeof Retiro>, unknown, z.output<typeof Retiro>>({
    resolver: zodResolver(Retiro),
    defaultValues: { motivo: "" },
  });
  const retirar = useMutation({
    mutationFn: (datos: z.output<typeof Retiro>) =>
      leer(
        api.adjuntos.piezas[":id"][":adjuntoId"].retiro.$post({
          param: { id: String(piezaId), adjuntoId: String(adjuntoId) },
          json: datos,
        }),
      ),
    onSuccess: async () => {
      setAbierto(false);
      await alGuardar("Archivo retirado");
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Retirar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => retirar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>Retirar {nombre}</DialogTitle>
            <DialogDescription>
              Deja de mostrarse en la ficha. El archivo no se borra y el retiro queda en el historial.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={retirar.error} />
            <Field data-invalid={Boolean(form.formState.errors.motivo)}>
              <FieldLabel htmlFor={`retiro-${adjuntoId}`}>Motivo</FieldLabel>
              <Textarea id={`retiro-${adjuntoId}`} {...form.register("motivo")} />
              <FieldError errors={[form.formState.errors.motivo]} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={retirar.isPending}>
              Retirar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
