// Ficha de una pieza (RF-44) y su edición (RF-01, RF-08, RF-09, RF-12, RF-25), según los permisos. Marca la información
// incompleta (RF-27) y muestra los historiales de estado y de ubicación (RF-23, RF-26). Las acciones con su propio
// flujo (identificadores, estado, curación, baja) están en `ficha/Acciones.tsx`.
// Las fotos y los documentos están en `ficha/Adjuntos.tsx` (RF-10, RF-11).
// Los datos de origen de cada importación que tocó la pieza se muestran al final (RF-37).
import { ETIQUETAS_REVISION, type FichaPieza as Ficha } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import type { z } from "zod";
import {
  type Campo,
  CamposFicha,
  type ValorCampo,
  camposEditables,
  type DatosFicha,
  porGrupo,
  valoresParaApi,
} from "@/componentes/CamposFicha";
import { CLAVES, ErrorDe, fecha, marcarErrores, useAlGuardar, useCampos, useDiccionarios } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { CambiarEstado, Curacion, DarDeBaja, Identificadores, Restaurar } from "./ficha/Acciones";
import { Documentos, Fotos } from "./ficha/Adjuntos";
import { Historial } from "./ficha/Historial";
import { PropuestasIa } from "./ficha/PropuestasIa";

export type DatosDeFicha = z.infer<typeof Ficha>;

export function FichaPieza() {
  const id = useParams().id!;
  const { puede, ve, sesion } = useSesion();
  const campos = useCampos();
  const ficha = useQuery({
    queryKey: [CLAVES.pieza, id],
    queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id } })),
  });

  if (ficha.isPending || campos.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (ficha.error || campos.error) return <ErrorDe error={ficha.error ?? campos.error} />;
  const p = ficha.data;
  const editable = puede("piezas:editar") && !p.bajaEn;

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <CardTitle className="text-xl">{p.denominacion}</CardTitle>
              <div className="flex flex-wrap gap-1">
                {p.bajaEn && <Badge variant="destructive">Dada de baja</Badge>}
                {p.faltantes.length > 0 && <Badge variant="outline">Incompleta</Badge>}
                {p.revision && <Badge variant="secondary">Curación: {ETIQUETAS_REVISION[p.revision]}</Badge>}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {p.bajaEn && (
              <Alert>
                <AlertDescription>
                  Dada de baja el {fecha(p.bajaEn)}. Motivo: {p.bajaMotivo}
                </AlertDescription>
              </Alert>
            )}
            {p.faltantes.length > 0 && (
              <Alert>
                <AlertDescription>
                  Información incompleta. Faltan: {p.faltantes.map((f) => f.etiqueta).join(", ")}.
                </AlertDescription>
              </Alert>
            )}
            {editable ? <EditarFicha ficha={p} campos={campos.data} /> : <VerFicha ficha={p} campos={campos.data} />}
          </CardContent>
        </Card>
        {ve("fotos") && <Fotos piezaId={p.id} editable={editable} />}
        {ve("documentos") && <Documentos piezaId={p.id} editable={editable} />}
        {editable && sesion?.ia && <PropuestasIa ficha={p} />}
        {p.origen.length > 0 && <DatosOrigen origen={p.origen} />}
      </div>

      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Registrada por</span> {p.creadoPor}, {fecha(p.creadoEn)}
            </p>
            <p>
              <span className="text-muted-foreground">Último cambio</span> {p.modificadoPor}, {fecha(p.modificadoEn)}
            </p>
          </CardContent>
        </Card>
        {ve("identificadores") && <Identificadores ficha={p} editable={editable} />}
        {ve("estado") && <CambiarEstado ficha={p} editable={editable} />}
        {ve("ubicacion") && <HistorialUbicacion ficha={p} />}
        {p.revision && <Curacion ficha={p} />}
        {puede("piezas:aprobar") && (p.bajaEn ? <Restaurar id={id} /> : <DarDeBaja id={id} />)}
        {puede("piezas:aprobar") && <Historial piezaId={p.id} />}
        <Button variant="ghost" asChild>
          <Link to="/piezas">← Volver a la búsqueda</Link>
        </Button>
      </div>
    </div>
  );
}

/** Los términos asignados de cada campo de tesauro, por clave, como los espera el formulario. */
function terminosPorClave(ficha: DatosDeFicha, campos: Campo[]) {
  const porClave: Record<string, { id: number; etiqueta: string; ruta: string[] }[]> = {};
  for (const c of campos.filter((c) => c.tipo === "termino"))
    porClave[c.clave] = ficha.terminos
      .filter((t) => t.campoId === c.id && t.terminoId !== null)
      .map((t) => ({ id: t.terminoId!, etiqueta: t.etiqueta ?? t.valorOriginal, ruta: [] }));
  return porClave;
}

/** Los valores históricos de un campo de tesauro que aún no tienen término (RF-21): se muestran tal cual. */
const historicos = (ficha: DatosDeFicha, campo: Campo) =>
  ficha.terminos.filter((t) => t.campoId === campo.id && t.terminoId === null).map((t) => t.valorOriginal);

function EditarFicha({ ficha, campos }: { ficha: DatosDeFicha; campos: Campo[] }) {
  const alGuardar = useAlGuardar(CLAVES.pieza, CLAVES.piezas);
  const form = useForm<DatosFicha>({
    values: {
      denominacion: ficha.denominacion,
      identificadores: [],
      estadoId: null,
      coleccionId: ficha.coleccion?.id ?? null,
      regimenId: ficha.regimen?.id ?? null,
      condicionesUso: ficha.condicionesUso ?? "",
      ubicacionId: ficha.ubicacion?.id ?? null,
      valores: { ...(ficha.valores as Record<string, ValorCampo>), ...terminosPorClave(ficha, campos) },
    },
    // Si la ficha se recarga por otra acción (por ejemplo, aplicar datos propuestos por la IA), lo que el usuario
    // está editando sin guardar se conserva.
    resetOptions: { keepDirtyValues: true },
  });
  const guardar = useMutation({
    mutationFn: (d: DatosFicha) =>
      leer(
        api.piezas[":id"].$patch({
          param: { id: String(ficha.id) },
          json: {
            denominacion: d.denominacion,
            coleccionId: d.coleccionId,
            regimenId: d.regimenId,
            condicionesUso: d.condicionesUso,
            ...(d.ubicacionId !== null && { ubicacionId: d.ubicacionId }),
            valores: valoresParaApi(d.valores),
          },
        }),
      ),
    onSuccess: () => alGuardar(),
    onError: (e) => marcarErrores(e, form.setError),
  });
  const conHistoricos = campos.filter((c) => c.tipo === "termino" && historicos(ficha, c).length);

  return (
    <form onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)} noValidate className="space-y-4">
      <ErrorDe error={guardar.error} />
      <CamposFicha form={form} campos={campos} />
      {conHistoricos.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Valores históricos sin normalizar:{" "}
          {conHistoricos.map((c) => `${c.etiqueta}: ${historicos(ficha, c).join(", ")}`).join(" · ")}. Se asignan a un
          término en Vocabularios › Normalización.
        </p>
      )}
      <Button type="submit" disabled={guardar.isPending || !form.formState.isDirty}>
        {guardar.isPending ? "Guardando…" : "Guardar cambios"}
      </Button>
    </form>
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
    ] as const
  ).filter(([clave]) => ve(clave));

  return (
    <div className="space-y-4">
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
          <h3 className="mb-2 text-sm font-semibold">{grupo}</h3>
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

function HistorialUbicacion({ ficha }: { ficha: DatosDeFicha }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ubicación</CardTitle>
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
