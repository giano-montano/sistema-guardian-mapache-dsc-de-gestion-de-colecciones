// Tesauros (RF-15), sus términos jerárquicos (RF-16, RF-20) y la importación desde archivo (RF-17). A la izquierda, los
// tesauros; al centro, el árbol de términos, y a la derecha, el término elegido con todo lo suyo o su formulario. La
// jerarquía se carga por niveles: un tesauro externo puede tener miles de términos.
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { TerminoDatos, TesauroDatos } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRight, CornerDownRight, Pencil, Plus, Route, X } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import { CLAVES, ErrorDe, useAlGuardar, useCampos, useTesauros } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { type PasoRecorrido, iniciarRecorrido } from "@/lib/recorrido";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";
import { ImportarTesauro } from "./ImportarTesauro";

type Tesauro = NonNullable<ReturnType<typeof useTesauros>["data"]>[number];
type Termino = Awaited<ReturnType<typeof leerNivel>>[number];

const leerNivel = (tesauroId: number, padreId?: number | null) =>
  leer(
    api.vocabularios.tesauros[":id"].terminos.$get({
      param: { id: String(tesauroId) },
      query: padreId ? { padreId: String(padreId) } : {},
    }),
  );

const useNivel = (tesauroId: number, padreId: number | null) =>
  useQuery({ queryKey: [CLAVES.terminos, tesauroId, padreId], queryFn: () => leerNivel(tesauroId, padreId) });

/** El término elegido en el árbol: se guarda dónde está (su genérico), no una copia, para verlo siempre al día. */
interface Eleccion {
  id: number;
  padre: { id: number; etiqueta: string } | null;
}

/** Lo que muestra el panel de la derecha. */
type Panel =
  | { modo: "ayuda" }
  | { modo: "ver"; eleccion: Eleccion }
  | { modo: "editar"; eleccion: Eleccion }
  | { modo: "nuevo"; padre: Eleccion["padre"] };

const RECORRIDO: PasoRecorrido[] = [
  {
    en: "[data-recorrido=tesauros]",
    titulo: "Un tesauro por cada campo",
    texto:
      "Cada tesauro es la lista de palabras de un campo de la ficha: uno para los materiales, otro para las técnicas. Elige uno para ver sus términos.",
    lado: "right",
  },
  {
    en: "[data-recorrido=arbol]",
    titulo: "Los términos, de lo general a lo específico",
    texto: "Abre un término con la flecha para ver los que tiene dentro. Haz clic en su nombre para ver sus datos.",
    lado: "right",
  },
  {
    en: "[data-recorrido=panel-termino]",
    titulo: "Todo sobre el término elegido",
    texto:
      "Aquí ves sus otros nombres, a qué término pertenece y cuántas piezas lo usan. Desde aquí lo editas o le agregas uno más específico.",
    lado: "left",
  },
];

export function Tesauros() {
  const { puede } = useSesion();
  const tesauros = useTesauros();
  const [params, setParams] = useSearchParams();
  const elegido = tesauros.data?.find((t) => String(t.id) === params.get("tesauro")) ?? tesauros.data?.[0];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="space-y-3" data-recorrido="tesauros">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-sm font-semibold">Tesauros</h2>
          {puede("configuracion:crear") && <FormularioTesauro />}
        </div>
        {Boolean(tesauros.data?.length) && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5 text-muted-foreground"
            onClick={() => void iniciarRecorrido(RECORRIDO)}
          >
            <Route data-icon="inline-start" /> Ver el recorrido
          </Button>
        )}
        <ErrorDe error={tesauros.error} />
        {tesauros.data?.length === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-pretty text-muted-foreground">
            Todavía no hay tesauros. Crea el primero, por ejemplo «Materiales» o «Técnicas», y después agrégale sus
            términos.
          </p>
        )}
        <ul className="space-y-1">
          {tesauros.data?.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-current={t.id === elegido?.id ? "true" : undefined}
                onClick={() => setParams({ tesauro: String(t.id) })}
                className={cn(
                  "w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150",
                  t.id === elegido?.id
                    ? "border-primary bg-secondary text-secondary-foreground"
                    : "bg-card hover:border-input hover:bg-muted/60",
                  !t.activo && "text-muted-foreground",
                )}
              >
                <span className="font-medium">{t.nombre}</span>
                <span className="block text-xs text-muted-foreground">
                  {t.terminos.toLocaleString("es-PE")} {t.terminos === 1 ? "término" : "términos"} ·{" "}
                  {t.fuente === "propio" ? "propio del museo" : "externo"}
                  {!t.activo && " · inactivo"}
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
  const campos = useCampos();
  const alGuardar = useAlGuardar(CLAVES.tesauros);
  const [panel, setPanel] = useState<Panel>({ modo: "ayuda" });
  // Los términos abiertos en el árbol: al agregar un específico, su genérico se abre para que se vea.
  const [abiertos, setAbiertos] = useState<ReadonlySet<number>>(new Set());
  const abrir = (id: number, abierto = true) =>
    setAbiertos((actuales) => {
      const nuevos = new Set(actuales);
      if (abierto) nuevos.add(id);
      else nuevos.delete(id);
      return nuevos;
    });
  const activar = useMutation({
    mutationFn: (activo: boolean) =>
      leer(api.vocabularios.tesauros[":id"].estado.$post({ param: { id: String(tesauro.id) }, json: { activo } })),
    onSuccess: () => alGuardar(),
    onError: (e) => toast.error(e.message),
  });
  const usadoEn = campos.data?.filter((c) => c.tesauroId === tesauro.id).map((c) => c.etiqueta) ?? [];
  const elegidoId = panel.modo === "ver" || panel.modo === "editar" ? panel.eleccion.id : null;

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b p-4">
        <div className="min-w-0 space-y-1">
          <h2 className="font-heading text-lg font-semibold">
            {tesauro.nombre} {!tesauro.activo && <Badge variant="outline">Inactivo</Badge>}
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            {usadoEn.length ? (
              <>
                Sus términos se eligen al llenar {usadoEn.length === 1 ? "el campo" : "los campos"}{" "}
                <span className="font-medium text-foreground">{usadoEn.join(", ")}</span> de la ficha.
              </>
            ) : (
              <>
                Todavía no se usa en la ficha. Para usarlo, asócialo a un campo en{" "}
                <Link to="/configuracion/campos" className="underline underline-offset-2">
                  Configuración › Campos de la ficha
                </Link>
                .
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {puede("configuracion:crear") && tesauro.activo && (
            <ImportarTesauro tesauroId={tesauro.id} nombre={tesauro.nombre} />
          )}
          {puede("configuracion:editar") && (
            <>
              <FormularioTesauro tesauro={tesauro} />
              <Button
                variant="ghost"
                size="sm"
                disabled={activar.isPending}
                onClick={() => activar.mutate(!tesauro.activo)}
              >
                {tesauro.activo ? "Desactivar" : "Activar"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section aria-label="Términos" className="space-y-2 p-4 max-lg:border-b lg:border-r" data-recorrido="arbol">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Términos</h3>
            {puede("configuracion:crear") && (
              <Button variant="outline" size="sm" onClick={() => setPanel({ modo: "nuevo", padre: null })}>
                <Plus data-icon="inline-start" /> Agregar término
              </Button>
            )}
          </div>
          <NivelTerminos
            tesauroId={tesauro.id}
            padre={null}
            elegidoId={elegidoId}
            abiertos={abiertos}
            abrir={abrir}
            elegir={(eleccion) => setPanel({ modo: "ver", eleccion })}
          />
        </section>

        <section aria-label="Detalle del término" className="p-4" data-recorrido="panel-termino">
          {panel.modo === "ayuda" && <ComoSeArma />}
          {panel.modo === "ver" && (
            <VerTermino
              tesauroId={tesauro.id}
              eleccion={panel.eleccion}
              alEditar={() => setPanel({ modo: "editar", eleccion: panel.eleccion })}
              alAgregarEspecifico={(t) => setPanel({ modo: "nuevo", padre: { id: t.id, etiqueta: t.etiqueta } })}
              alCerrar={() => setPanel({ modo: "ayuda" })}
            />
          )}
          {(panel.modo === "editar" || panel.modo === "nuevo") && (
            <FormularioTermino
              // Otro término u otro genérico: formulario nuevo, sin restos del anterior.
              key={panel.modo === "editar" ? `e${panel.eleccion.id}` : `n${panel.padre?.id ?? 0}`}
              tesauroId={tesauro.id}
              eleccion={panel.modo === "editar" ? panel.eleccion : null}
              padre={panel.modo === "editar" ? panel.eleccion.padre : panel.padre}
              alCancelar={() =>
                setPanel(panel.modo === "editar" ? { modo: "ver", eleccion: panel.eleccion } : { modo: "ayuda" })
              }
              alGuardar={(eleccion) => {
                if (eleccion.padre) abrir(eleccion.padre.id);
                setPanel({ modo: "ver", eleccion });
              }}
            />
          )}
        </section>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- el árbol

interface PropsArbol {
  tesauroId: number;
  elegidoId: number | null;
  abiertos: ReadonlySet<number>;
  abrir: (id: number, abierto?: boolean) => void;
  elegir: (eleccion: Eleccion) => void;
}

/** Un nivel de la jerarquía. Cada término con específicos se abre para cargar el nivel siguiente. */
function NivelTerminos({ padre, ...arbol }: PropsArbol & { padre: Eleccion["padre"] }) {
  const nivel = useNivel(arbol.tesauroId, padre?.id ?? null);
  if (nivel.error) return <ErrorDe error={nivel.error} />;
  if (!nivel.data) return <p className="py-1 pl-7 text-sm text-muted-foreground">Cargando…</p>;
  if (!nivel.data.length && !padre)
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-pretty text-muted-foreground">
        Este tesauro todavía no tiene términos. Agrega el primero con «Agregar término» o impórtalos desde un Excel.
      </p>
    );
  return (
    <ul role={padre ? "group" : "tree"} className={cn(padre && "ml-3.5 border-l pl-2")}>
      {nivel.data.map((t) => (
        <FilaTermino key={t.id} termino={t} padre={padre} {...arbol} />
      ))}
    </ul>
  );
}

function FilaTermino({ termino: t, padre, ...arbol }: PropsArbol & { termino: Termino; padre: Eleccion["padre"] }) {
  const abierto = arbol.abiertos.has(t.id);
  const elegido = arbol.elegidoId === t.id;
  return (
    <li role="treeitem" aria-expanded={t.especificos ? abierto : undefined} aria-selected={elegido}>
      <div className="flex items-center gap-0.5">
        {t.especificos ? (
          <button
            type="button"
            aria-label={abierto ? `Cerrar ${t.etiqueta}` : `Ver los términos dentro de ${t.etiqueta}`}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => arbol.abrir(t.id, !abierto)}
          >
            <ChevronRight
              className={cn("size-4 transition-transform duration-150 ease-salida", abierto && "rotate-90")}
            />
          </button>
        ) : (
          <span aria-hidden className="size-7 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => arbol.elegir({ id: t.id, padre })}
          className={cn(
            "flex min-w-0 flex-1 items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150",
            elegido ? "bg-secondary font-medium text-secondary-foreground" : "hover:bg-muted",
            !t.activo && "text-muted-foreground line-through decoration-muted-foreground/50",
          )}
        >
          <span className="min-w-0 truncate">{t.etiqueta}</span>
          {t.especificos > 0 && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums no-underline">
              {t.especificos}
            </span>
          )}
        </button>
      </div>
      {abierto && t.especificos > 0 && <NivelTerminos padre={{ id: t.id, etiqueta: t.etiqueta }} {...arbol} />}
    </li>
  );
}

// ---------------------------------------------------------------- el panel: ayuda, ver y editar

const Nota = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-pretty text-muted-foreground">{children}</span>
);

/** Qué es cada cosa de un tesauro, con un ejemplo dibujado como el árbol real. Se ve mientras no hay un término elegido. */
function ComoSeArma() {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Cómo se arma un tesauro</h3>
        <p className="text-sm text-pretty text-muted-foreground">
          Un tesauro es la lista ordenada de palabras que el museo acepta para un campo. Así todos escriben «Cerámica»
          de la misma forma y las piezas se encuentran. Elige un término de la izquierda para ver sus datos.
        </p>
      </div>
      <figure className="space-y-2 rounded-lg bg-muted/60 p-4">
        <figcaption className="text-xs font-medium text-muted-foreground">Ejemplo</figcaption>
        <ul className="space-y-2.5 text-sm">
          <li className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[9.5rem_1fr]">
            <span className="font-medium">Cerámica</span>
            <Nota>
              <b className="font-medium text-foreground">Término general.</b> Agrupa a otros más precisos.
            </Nota>
          </li>
          <li className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[9.5rem_1fr]">
            <span className="flex items-center gap-1.5 pl-3 font-medium">
              <CornerDownRight className="size-3.5 text-muted-foreground" /> Loza
            </span>
            <Nota>
              <b className="font-medium text-foreground">Término específico</b> de Cerámica. Quien busque piezas de
              Cerámica también encuentra las de Loza.
            </Nota>
          </li>
          <li className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[9.5rem_1fr]">
            <span className="pl-3">
              <Badge variant="outline">Alfarería</Badge>
            </span>
            <Nota>
              <b className="font-medium text-foreground">Otro nombre</b> (sinónimo) de Cerámica. Si alguien escribe
              «Alfarería» en una ficha, el sistema le ofrece «Cerámica».
            </Nota>
          </li>
        </ul>
      </figure>
    </div>
  );
}

/** Busca al término elegido en su nivel del árbol (ya en caché): así el panel muestra siempre lo último guardado. */
function useElegido(tesauroId: number, eleccion: Eleccion) {
  const nivel = useNivel(tesauroId, eleccion.padre?.id ?? null);
  return { ...nivel, termino: nivel.data?.find((t) => t.id === eleccion.id) };
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[9.5rem_1fr]">
      <dt className="text-sm text-muted-foreground">{titulo}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

function VerTermino({
  tesauroId,
  eleccion,
  alEditar,
  alAgregarEspecifico,
  alCerrar,
}: {
  tesauroId: number;
  eleccion: Eleccion;
  alEditar: () => void;
  alAgregarEspecifico: (t: Termino) => void;
  alCerrar: () => void;
}) {
  const { puede } = useSesion();
  const { termino: t, isPending, error } = useElegido(tesauroId, eleccion);
  const [confirmaEliminar, setConfirmaEliminar] = useState(false);
  const alGuardar = useAlGuardar(CLAVES.terminos, CLAVES.tesauros);
  const activar = useMutation({
    mutationFn: (activo: boolean) =>
      leer(api.vocabularios.terminos[":id"].estado.$post({ param: { id: String(eleccion.id) }, json: { activo } })),
    onSuccess: (_, activo) => alGuardar(activo ? "Término activado" : "Término desactivado"),
    onError: (e) => toast.error(e.message),
  });
  const eliminar = useMutation({
    mutationFn: () => leer(api.vocabularios.terminos[":id"].$delete({ param: { id: String(eleccion.id) } })),
    onSuccess: async () => {
      alCerrar();
      await alGuardar("Término eliminado");
    },
    onError: (e) => toast.error(e.message),
  });

  if (error) return <ErrorDe error={error} />;
  if (isPending) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  if (!t)
    return (
      <p className="text-sm text-muted-foreground">
        Este término ya no está aquí: se movió o se eliminó. Elige otro del árbol.
      </p>
    );
  const sinUso = t.enUso === 0 && t.especificos === 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-heading text-lg font-semibold text-balance">{t.etiqueta}</h3>
          {!t.activo && (
            <p className="text-sm text-muted-foreground">
              Inactivo: no se ofrece en fichas nuevas, pero las piezas que ya lo tienen lo conservan.
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Cerrar el detalle" onClick={alCerrar}>
          <X />
        </Button>
      </div>
      <dl className="space-y-2.5">
        <Dato titulo="Pertenece a">
          {eleccion.padre ? (
            eleccion.padre.etiqueta
          ) : (
            <span className="text-muted-foreground">Primer nivel (no está dentro de otro término)</span>
          )}
        </Dato>
        <Dato titulo="Otros nombres">
          {t.sinonimos.length ? (
            <span className="flex flex-wrap gap-1">
              {t.sinonimos.map((s) => (
                <Badge key={s} variant="outline">
                  {s}
                </Badge>
              ))}
            </span>
          ) : (
            <span className="text-muted-foreground">Ninguno</span>
          )}
        </Dato>
        <Dato titulo="Términos dentro">
          {t.especificos ? (
            `${t.especificos} más ${t.especificos === 1 ? "específico" : "específicos"}`
          ) : (
            <span className="text-muted-foreground">Ninguno</span>
          )}
        </Dato>
        <Dato titulo="Piezas que lo usan">
          <span className="tabular-nums">{t.enUso.toLocaleString("es-PE")}</span>
        </Dato>
        {t.notaAlcance && (
          <Dato titulo="Cuándo usarlo">
            <span className="whitespace-pre-line">{t.notaAlcance}</span>
          </Dato>
        )}
        {t.codigoOrigen && (
          <Dato titulo="Código de origen">
            <span className="font-mono text-xs break-all">{t.codigoOrigen}</span>
          </Dato>
        )}
      </dl>

      {confirmaEliminar ? (
        <div className="space-y-2 rounded-lg bg-destructive/8 p-3 text-sm">
          <p>¿Eliminar «{t.etiqueta}»? No se puede deshacer.</p>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" disabled={eliminar.isPending} onClick={() => eliminar.mutate()}>
              Sí, eliminar
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmaEliminar(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {puede("configuracion:editar") && (
              <Button size="sm" onClick={alEditar}>
                <Pencil data-icon="inline-start" /> Editar
              </Button>
            )}
            {puede("configuracion:crear") && (
              <Button variant="outline" size="sm" onClick={() => alAgregarEspecifico(t)}>
                <Plus data-icon="inline-start" /> Agregar uno más específico
              </Button>
            )}
            {puede("configuracion:editar") && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activar.isPending}
                  onClick={() => activar.mutate(!t.activo)}
                >
                  {t.activo ? "Desactivar" : "Activar"}
                </Button>
                {sinUso && (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmaEliminar(true)}>
                    Eliminar
                  </Button>
                )}
              </>
            )}
          </div>
          {puede("configuracion:editar") && !sinUso && (
            <p className="text-xs text-pretty text-muted-foreground">
              No se puede eliminar porque {t.enUso > 0 ? "hay piezas que lo usan" : "tiene términos dentro"}. Si ya no
              debe usarse, desactívalo.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Crea un término (dentro de `padre`, si lo hay) o edita el elegido. Va en el panel, sin ventana aparte. */
function FormularioTermino({
  tesauroId,
  eleccion,
  padre,
  alCancelar,
  alGuardar: alTerminar,
}: {
  tesauroId: number;
  eleccion: Eleccion | null;
  padre: Eleccion["padre"];
  alCancelar: () => void;
  alGuardar: (eleccion: Eleccion) => void;
}) {
  const nivel = useNivel(tesauroId, eleccion?.padre?.id ?? null);
  const termino = eleccion ? nivel.data?.find((t) => t.id === eleccion.id) : undefined;
  const [generico, setGenerico] = useState<Eleccion["padre"]>(padre);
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
    resetOptions: { keepDirtyValues: true },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof TerminoDatos>) => {
      if (eleccion) {
        await leer(api.vocabularios.terminos[":id"].$put({ param: { id: String(eleccion.id) }, json: datos }));
        return eleccion.id;
      }
      const creado = await leer(
        api.vocabularios.tesauros[":id"].terminos.$post({ param: { id: String(tesauroId) }, json: datos }),
      );
      return creado.id;
    },
    onSuccess: async (id, datos) => {
      await alGuardar(eleccion ? "Término guardado" : "Término agregado");
      alTerminar({ id, padre: datos.padreId === null ? null : generico });
    },
  });
  const errores = form.formState.errors;
  if (eleccion && !termino) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  return (
    <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate className="space-y-4">
      <div>
        <h3 className="font-heading text-lg font-semibold text-balance">
          {termino
            ? `Editar «${termino.etiqueta}»`
            : padre
              ? `Nuevo término dentro de «${padre.etiqueta}»`
              : "Nuevo término"}
        </h3>
        {termino && termino.enUso > 0 && (
          <p className="text-sm text-pretty text-muted-foreground">
            El cambio se verá en las {termino.enUso.toLocaleString("es-PE")} piezas que lo usan.
          </p>
        )}
      </div>
      <FieldGroup>
        <ErrorDe error={guardar.error} />
        <Field data-invalid={Boolean(errores.etiqueta)}>
          <FieldLabel htmlFor="termino-etiqueta">Nombre del término</FieldLabel>
          <Input id="termino-etiqueta" autoFocus={!termino} {...form.register("etiqueta")} />
          <FieldDescription>El nombre que el museo prefiere, como se verá en las fichas.</FieldDescription>
          <FieldError errors={[errores.etiqueta]} />
        </Field>
        <Field data-invalid={Boolean(errores.sinonimos)}>
          <FieldLabel htmlFor="termino-sinonimo">Otros nombres (sinónimos)</FieldLabel>
          <Controller
            control={form.control}
            name="sinonimos"
            render={({ field }) => <ListaDeTextos valores={field.value} onCambiar={field.onChange} />}
          />
          <FieldDescription>Quien escriba uno de estos nombres encontrará este término.</FieldDescription>
          <FieldError errors={[errores.sinonimos]} />
        </Field>
        <Field data-invalid={Boolean(errores.padreId)}>
          <FieldLabel>Pertenece a</FieldLabel>
          <Controller
            control={form.control}
            name="padreId"
            render={({ field }) =>
              field.value === null ? (
                <BuscadorTermino
                  tesauroId={tesauroId}
                  conInactivos
                  excluir={eleccion ? [eleccion.id] : []}
                  etiqueta="Buscar el término más general"
                  elegido={null}
                  onElegir={(t: TerminoElegido | null) => {
                    setGenerico(t && { id: t.id, etiqueta: t.etiqueta });
                    field.onChange(t?.id ?? null);
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{generico?.etiqueta}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => field.onChange(null)}>
                    Quitar o cambiar
                  </Button>
                </div>
              )
            }
          />
          <FieldDescription>
            El término más general que lo contiene. Déjalo vacío si es de primer nivel.
          </FieldDescription>
          <FieldError errors={[errores.padreId]} />
        </Field>
        <Field data-invalid={Boolean(errores.notaAlcance)}>
          <FieldLabel htmlFor="termino-nota">Cuándo usarlo (opcional)</FieldLabel>
          <Textarea id="termino-nota" rows={2} {...form.register("notaAlcance")} />
          <FieldError errors={[errores.notaAlcance]} />
        </Field>
        <Field data-invalid={Boolean(errores.codigoOrigen)}>
          <FieldLabel htmlFor="termino-codigo">Código de origen (opcional)</FieldLabel>
          <Input id="termino-codigo" {...form.register("codigoOrigen")} />
          <FieldDescription>Solo si el término viene de un tesauro externo, como el TAA.</FieldDescription>
          <FieldError errors={[errores.codigoOrigen]} />
        </Field>
      </FieldGroup>
      <div className="flex gap-2">
        <Button type="submit" disabled={guardar.isPending}>
          {guardar.isPending ? "Guardando…" : termino ? "Guardar cambios" : "Agregar término"}
        </Button>
        <Button type="button" variant="ghost" onClick={alCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- el tesauro

function FormularioTesauro({ tesauro }: { tesauro?: Tesauro }) {
  const [abierto, setAbierto] = useState(false);
  const [, setParams] = useSearchParams();
  const alGuardar = useAlGuardar(CLAVES.tesauros);
  const form = useForm<z.input<typeof TesauroDatos>, unknown, z.output<typeof TesauroDatos>>({
    resolver: zodResolver(TesauroDatos),
    values: { nombre: tesauro?.nombre ?? "", fuente: tesauro?.fuente ?? "propio", version: tesauro?.version ?? "" },
  });
  const guardar = useMutation({
    mutationFn: async (datos: z.output<typeof TesauroDatos>) => {
      if (tesauro) {
        await leer(api.vocabularios.tesauros[":id"].$put({ param: { id: String(tesauro.id) }, json: datos }));
        return tesauro.id;
      }
      return (await leer(api.vocabularios.tesauros.$post({ json: datos }))).id;
    },
    onSuccess: async (id) => {
      setAbierto(false);
      if (!tesauro) form.reset();
      await alGuardar(tesauro ? "Tesauro guardado" : "Tesauro creado: ahora agrégale sus términos");
      // El tesauro nuevo queda abierto, listo para agregarle términos.
      if (!tesauro) setParams({ tesauro: String(id) });
    },
  });
  const errores = form.formState.errors;

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        {tesauro ? (
          <Button variant="outline" size="sm">
            Editar tesauro
          </Button>
        ) : (
          <Button size="sm">
            <Plus data-icon="inline-start" /> Nuevo
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{tesauro ? `Tesauro «${tesauro.nombre}»` : "Nuevo tesauro"}</DialogTitle>
            {!tesauro && (
              <DialogDescription>
                Un tesauro por cada campo que necesite palabras controladas, por ejemplo «Materiales» o «Técnicas».
              </DialogDescription>
            )}
          </DialogHeader>
          <FieldGroup className="my-4">
            <ErrorDe error={guardar.error} />
            <Field data-invalid={Boolean(errores.nombre)}>
              <FieldLabel htmlFor="tesauro-nombre">Nombre</FieldLabel>
              <Input id="tesauro-nombre" {...form.register("nombre")} />
              <FieldError errors={[errores.nombre]} />
            </Field>
            <Field data-invalid={Boolean(errores.fuente)}>
              <FieldLabel htmlFor="tesauro-fuente">De dónde viene</FieldLabel>
              <NativeSelect id="tesauro-fuente" {...form.register("fuente")}>
                <NativeSelectOption value="propio">Lo arma el museo</NativeSelectOption>
                <NativeSelectOption value="externo">Viene de fuera (por ejemplo, el TAA)</NativeSelectOption>
              </NativeSelect>
              <FieldError errors={[errores.fuente]} />
            </Field>
            <Field data-invalid={Boolean(errores.version)}>
              <FieldLabel htmlFor="tesauro-version">Versión (opcional)</FieldLabel>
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
      {valores.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {valores.map((v) => (
            <Badge key={v} variant="secondary" className="gap-1">
              {v}
              <button
                type="button"
                aria-label={`Quitar ${v}`}
                onClick={() => onCambiar(valores.filter((x) => x !== v))}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          id="termino-sinonimo"
          placeholder="Escribe un nombre y presiona Enter"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={alPresionar}
          // Lo escrito sin Enter también cuenta al guardar.
          onBlur={agregar}
        />
        <Button type="button" variant="outline" onClick={agregar}>
          Agregar
        </Button>
      </div>
    </div>
  );
}
