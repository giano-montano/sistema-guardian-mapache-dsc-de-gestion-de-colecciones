// Ficha de una pieza (RF-44): su cabecera con la imagen principal y las acciones, y pestañas para lo demás, según los
// permisos y la visibilidad del rol (RF-57). Marca la información incompleta (RF-27). La edición de los datos está en
// `EditarPieza.tsx`; las acciones con su propio flujo (identificadores, estado, ubicación, curación, baja), en
// `ficha/Acciones.tsx`, y las fotos y los documentos (RF-10, RF-11), en `ficha/Adjuntos.tsx`. Los datos de origen de cada
// importación que tocó la pieza tienen su pestaña (RF-37).
import { ETIQUETAS_REVISION, type FichaPieza as Ficha } from "@matp/esquemas";
import { useQuery } from "@tanstack/react-query";
import { ImageOff, Pencil, Printer } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import type { z } from "zod";
import { type Campo, type ValorCampo, camposEditables, porGrupo } from "@/componentes/CamposFicha";
import { CLAVES, ErrorDe, fecha, useCampos, useDiccionarios } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";
import { CambiarEstado, CambiarUbicacion, Curacion, DarDeBaja, Identificadores, Restaurar } from "./ficha/Acciones";
import { Documentos, Fotos, useAdjuntos } from "./ficha/Adjuntos";
import { Historial } from "./ficha/Historial";
import { PropuestasIa } from "./ficha/PropuestasIa";

export type DatosDeFicha = z.infer<typeof Ficha>;

export function FichaPieza() {
  const id = useParams().id!;
  const { puede, ve, sesion } = useSesion();
  const [params, setParams] = useSearchParams();
  const campos = useCampos();
  const ficha = useQuery({
    queryKey: [CLAVES.pieza, id],
    queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id } })),
  });
  const adjuntos = useAdjuntos(Number(id), ve("fotos") || ve("documentos"));

  if (ficha.isPending || campos.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (ficha.error || campos.error) return <ErrorDe error={ficha.error ?? campos.error} />;
  const p = ficha.data;
  const editable = puede("piezas:editar") && !p.bajaEn;
  const principal = adjuntos.data?.fotos.find((f) => f.principal);

  const pestanas = [
    { id: "datos", texto: "Datos", ver: true },
    { id: "fotos", texto: `Fotografías${adjuntos.data ? ` (${adjuntos.data.fotos.length})` : ""}`, ver: ve("fotos") },
    {
      id: "documentos",
      texto: `Documentos${adjuntos.data ? ` (${adjuntos.data.documentos.length})` : ""}`,
      ver: ve("documentos"),
    },
    { id: "historial", texto: "Historial de cambios", ver: puede("piezas:aprobar") },
    { id: "origen", texto: "Datos de origen", ver: p.origen.length > 0 },
  ].filter((t) => t.ver);
  const pedida = params.get("seccion");
  const activa = pestanas.some((t) => t.id === pedida) ? pedida : "datos";

  return (
    <div className="space-y-4">
      <Card className="print:border-0 print:shadow-none">
        <CardContent className="flex flex-col gap-4 sm:flex-row">
          {ve("fotos") && (
            <button
              type="button"
              aria-label={principal ? "Ver las fotografías" : "Sin fotografía: ir a la pestaña Fotografías"}
              onClick={() => setParams({ seccion: "fotos" }, { replace: true })}
              className="size-32 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-36"
            >
              {principal ? (
                <img
                  src={principal.urlMiniatura ?? principal.url}
                  alt={principal.descripcion ?? p.denominacion}
                  className="size-full object-cover"
                />
              ) : (
                <span className="grid size-full place-items-center gap-1 text-xs text-muted-foreground">
                  <span className="grid justify-items-center gap-1">
                    <ImageOff className="size-6" />
                    {editable ? "Agregar foto" : "Sin foto"}
                  </span>
                </span>
              )}
            </button>
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm text-muted-foreground print:hidden">
              <Link to="/piezas" className="hover:underline">
                ← Piezas
              </Link>
            </p>
            <h1 className="font-heading text-2xl font-semibold text-balance">{p.denominacion}</h1>
            <div className="flex flex-wrap gap-1">
              {p.estado && <Badge variant="secondary">{p.estado.nombre}</Badge>}
              {p.bajaEn && <Badge variant="destructive">Dada de baja</Badge>}
              {p.faltantes.length > 0 && <Badge variant="outline">Incompleta</Badge>}
              {p.revision && <Badge variant="outline">Curación: {ETIQUETAS_REVISION[p.revision].toLowerCase()}</Badge>}
              {p.identificadores.map((i) => (
                <Badge key={i.id} variant="outline" title={i.tipo}>
                  {i.tipo}: {i.valorOriginal}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1 print:hidden">
              {editable && (
                <Button asChild>
                  <Link to={`/piezas/${p.id}/editar`}>
                    <Pencil data-icon="inline-start" /> Editar ficha
                  </Link>
                </Button>
              )}
              <Button variant="outline" onClick={() => window.print()}>
                <Printer data-icon="inline-start" /> Imprimir
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {p.bajaEn && (
        <Alert>
          <AlertDescription>
            Dada de baja el {fecha(p.bajaEn)}. Motivo: {p.bajaMotivo}
          </AlertDescription>
        </Alert>
      )}
      {p.faltantes.length > 0 && (
        <Alert className="print:hidden">
          <AlertDescription>
            <span>
              Información incompleta. Faltan: {p.faltantes.map((f) => f.etiqueta).join(", ")}.
              {editable && (
                <>
                  {" "}
                  <Link to={`/piezas/${p.id}/editar`} className="font-medium underline">
                    Completar ahora
                  </Link>
                </>
              )}
            </span>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)] print:block">
        <div className="min-w-0 space-y-4">
          <nav aria-label="Secciones de la ficha" className="flex flex-wrap gap-1 border-b pb-2 print:hidden">
            {pestanas.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={t.id === activa ? "page" : undefined}
                onClick={() => setParams({ seccion: t.id }, { replace: true })}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm",
                  t.id === activa ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.texto}
              </button>
            ))}
          </nav>
          {activa === "datos" && (
            <>
              <Card>
                <CardContent>
                  <VerFicha ficha={p} campos={campos.data} />
                </CardContent>
              </Card>
              {editable && sesion?.ia && <PropuestasIa ficha={p} />}
            </>
          )}
          {activa === "fotos" && <Fotos piezaId={p.id} editable={editable} />}
          {activa === "documentos" && <Documentos piezaId={p.id} editable={editable} />}
          {activa === "historial" && <Historial piezaId={p.id} />}
          {activa === "origen" && <DatosOrigen origen={p.origen} />}
        </div>

        <aside className="space-y-4 print:hidden">
          {ve("identificadores") && <Identificadores ficha={p} editable={editable} />}
          {ve("estado") && <CambiarEstado ficha={p} editable={editable} />}
          {ve("ubicacion") && <CambiarUbicacion ficha={p} editable={editable} />}
          {p.revision && <Curacion ficha={p} />}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Registro</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>
                <span className="text-muted-foreground">Registrada por</span> {p.creadoPor}, {fecha(p.creadoEn)}
              </p>
              <p>
                <span className="text-muted-foreground">Último cambio</span> {p.modificadoPor}, {fecha(p.modificadoEn)}
              </p>
            </CardContent>
          </Card>
          {puede("piezas:aprobar") && (p.bajaEn ? <Restaurar id={id} /> : <DarDeBaja id={id} />)}
        </aside>
      </div>
    </div>
  );
}

function VerFicha({ ficha, campos }: { ficha: DatosDeFicha; campos: Campo[] }) {
  const diccionarios = useDiccionarios();
  const valores = ficha.valores as Record<string, ValorCampo>;
  const texto = (c: Campo): string | null => {
    if (c.tipo === "termino") {
      const terminos = ficha.terminos.filter((t) => t.campoId === c.id);
      return terminos.length
        ? terminos.map((t) => t.etiqueta ?? `${t.valorOriginal} (sin normalizar)`).join(", ")
        : null;
    }
    const v = valores[c.clave];
    if (v === undefined || v === null) return null;
    if (c.tipo === "si_no") return v ? "Sí" : "No";
    if (c.tipo === "diccionario")
      return diccionarios.data?.flatMap((d) => d.valores).find((x) => x.id === v)?.etiqueta ?? "…";
    return String(v);
  };
  const { ve } = useSesion();
  const generales = (
    [
      ["coleccion", "Colección", ficha.coleccion?.nombre ?? null],
      ["regimen_tenencia", "Régimen de tenencia", ficha.regimen?.nombre ?? null],
      ["regimen_tenencia", "Condiciones de uso", ficha.condicionesUso],
      ["ubicacion", "Ubicación", ficha.ubicacion?.nombre ?? null],
    ] as const
  ).filter(([clave]) => ve(clave));

  return (
    <div className="space-y-5">
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
        {generales.map(([, etiqueta, valor]) => (
          <Fila key={etiqueta} etiqueta={etiqueta} valor={valor} />
        ))}
      </dl>
      {porGrupo(
        camposEditables(
          campos.filter((c) => ve(c.clave)),
          valores,
        ),
      ).map(([grupo, delGrupo]) => (
        <section key={grupo}>
          <h2 className="mb-2 border-b pb-1 text-sm font-semibold">{grupo}</h2>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            {delGrupo.map((c) => (
              <Fila key={c.clave} etiqueta={c.etiqueta} valor={texto(c)} />
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** Los valores del archivo de cada importación (RF-37), tal como venían, aunque no tengan un campo en la ficha. */
function DatosOrigen({ origen }: { origen: DatosDeFicha["origen"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Datos de origen</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {origen.map((o) => (
          <section key={`${o.loteId}-${o.fila}`}>
            <h3 className="mb-2 text-muted-foreground">
              {o.archivo}, fila {o.fila} · {fecha(o.en)}
            </h3>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[14rem_1fr]">
              {o.datos.map(([k, v]) => (
                <Fila key={k} etiqueta={k} valor={v} />
              ))}
            </dl>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <>
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="whitespace-pre-line">{valor ?? <span className="text-muted-foreground">—</span>}</dd>
    </>
  );
}
