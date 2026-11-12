// Un lote de importación: mapear las columnas (RF-29), revisar las filas por categoría (RF-34) y qué cambiaría en cada
// pieza (RF-35), decidir los posibles duplicados (RF-33), aprobar o cancelar (RF-36), seguir el avance y descargar el
// reporte de errores (RF-38). Si se abre un lote que quedó a medio aplicar, sigue aplicándolo (guía §4).
import { useEffect, useRef, useState } from "react";
import { CLASES_FILA, ETIQUETAS_CLASE, type FilaLote, type Lote as LoteEsquema } from "@matp/esquemas";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import type { z } from "zod";
import { type Columna, EditorMapeo } from "@/componentes/EditorMapeo";
import { ErrorDe, fecha, useAlGuardar } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { Pasos } from "@/componentes/Pasos";
import { CLAVE_LOTES, ETIQUETA_ESTADO, PASOS_CARGA } from "./Cargas";
import { CLAVE_PLANTILLAS, usePlantillas } from "./Plantillas";

const CLAVE_LOTE = "lote-importacion";
const TAMANO = 50;
type Clase = (typeof CLASES_FILA)[number];

export function Lote() {
  const id = useParams().id!;
  const lote = useQuery({
    queryKey: [CLAVE_LOTE, id],
    queryFn: () => leer(api.importacion.lotes[":id"].$get({ param: { id } })),
  });
  if (lote.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (lote.error) return <ErrorDe error={lote.error} />;
  const l = lote.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-heading text-xl font-semibold">{l.nombreArchivo}</h1>
          <p className="text-sm text-muted-foreground">
            {l.total} filas · cargado por {l.creadoPor}, {fecha(l.creadoEn)}
            {l.aprobadoPor && ` · aprobado por ${l.aprobadoPor}, ${fecha(l.aprobadoEn!)}`}
          </p>
        </div>
        <Badge variant="secondary">{ETIQUETA_ESTADO[l.estado]}</Badge>
      </div>
      {l.estado !== "cancelado" && (
        <Card>
          <CardContent>
            <Pasos
              etiqueta="Pasos de esta carga"
              pasos={PASOS_CARGA}
              actual={{ mapeo: 1, listo: 2, aplicando: 3, aplicado: 4 }[l.estado]}
            />
          </CardContent>
        </Card>
      )}
      {(l.estado === "mapeo" || l.estado === "listo") && <Mapeo lote={l} />}
      {l.estado !== "mapeo" && <Revision lote={l} />}
      <Button variant="ghost" asChild>
        <Link to="/importacion/cargas">← Volver a las cargas</Link>
      </Button>
    </div>
  );
}

type LoteLeido = z.infer<typeof LoteEsquema>;

// ---------------------------------------------------------------- mapeo (RF-29)

function Mapeo({ lote }: { lote: LoteLeido }) {
  const { puede } = useSesion();
  const plantillas = usePlantillas();
  const cliente = useQueryClient();
  const [plantillaId, setPlantillaId] = useState<number | null>(lote.plantillaId ?? lote.plantillaSugerida);
  const [columnas, setColumnas] = useState<Columna[] | null>(null);
  const [nombrePlantilla, setNombrePlantilla] = useState("");
  const alGuardar = useAlGuardar(CLAVE_PLANTILLAS);

  // Las columnas del archivo, con el destino de la plantilla elegida (o del último procesamiento).
  const desde = (mapeo: Columna[]) => {
    const porEncabezado = new Map(mapeo.map((c) => [comparable(c.encabezado), c.destino]));
    return lote.encabezados.map((e) => ({ encabezado: e, destino: porEncabezado.get(comparable(e)) ?? null }));
  };
  const plantilla = plantillas.data?.find((p) => p.id === plantillaId);
  const actuales = columnas ?? desde(lote.columnas ?? plantilla?.columnas ?? []);

  const procesar = useMutation({
    mutationFn: () =>
      leer(
        api.importacion.lotes[":id"].procesar.$post({
          param: { id: lote.id },
          json: { plantillaId, columnas: actuales },
        }),
      ),
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: [CLAVE_LOTE, lote.id] });
      await cliente.invalidateQueries({ queryKey: [CLAVE_LOTES] });
    },
  });
  const guardarPlantilla = useMutation({
    mutationFn: () =>
      leer(
        api.importacion.plantillas.$post({ json: { nombre: nombrePlantilla, descripcion: null, columnas: actuales } }),
      ),
    onSuccess: async ({ id }) => {
      setPlantillaId(id);
      setNombrePlantilla("");
      await alGuardar("Plantilla guardada: la próxima carga del mismo tipo la reconoce sola");
    },
  });
  const editable = puede("importacion:crear");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">1. A dónde va cada columna</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Elige una plantilla o arma el mapeo. Lo que no tenga destino no se pierde: queda en los datos de origen de la
          pieza. Puedes volver a procesar con otro mapeo mientras el lote no esté aprobado.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label="Plantilla"
            value={plantillaId ?? ""}
            disabled={!editable}
            onChange={(e) => {
              // Elegir una plantilla reemplaza el mapeo en pantalla, también el del último procesamiento.
              const id = e.target.value ? Number(e.target.value) : null;
              setPlantillaId(id);
              setColumnas(desde(plantillas.data?.find((p) => p.id === id)?.columnas ?? []));
            }}
          >
            <NativeSelectOption value="">Sin plantilla</NativeSelectOption>
            {plantillas.data
              ?.filter((p) => p.activo)
              .map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.nombre}
                  {p.id === lote.plantillaSugerida ? " (coincide con el archivo)" : ""}
                </NativeSelectOption>
              ))}
          </NativeSelect>
        </div>
        <ErrorDe error={procesar.error ?? guardarPlantilla.error} />
        <EditorMapeo columnas={actuales} onCambio={setColumnas} deshabilitado={!editable} />
        {editable && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => procesar.mutate()} disabled={procesar.isPending}>
              {procesar.isPending ? "Procesando…" : lote.estado === "listo" ? "Volver a procesar" : "Procesar"}
            </Button>
            <Input
              aria-label="Nombre de la plantilla nueva"
              placeholder="Nombre para guardar este mapeo como plantilla"
              value={nombrePlantilla}
              onChange={(e) => setNombrePlantilla(e.target.value)}
              className="max-w-xs"
            />
            <Button
              variant="outline"
              disabled={!nombrePlantilla.trim() || guardarPlantilla.isPending}
              onClick={() => guardarPlantilla.mutate()}
            >
              Guardar como plantilla
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const comparable = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- revisión, aprobación y avance (RF-33 a RF-38)

function Revision({ lote }: { lote: LoteLeido }) {
  const { puede } = useSesion();
  const cliente = useQueryClient();
  const [clase, setClase] = useState<Clase | undefined>(undefined);
  const [pagina, setPagina] = useState(1);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [avance, setAvance] = useState<{ aplicadas: number; porAplicar: number } | null>(null);
  const aplicando = useRef(false);
  const param = { id: lote.id };

  const filas = useQuery({
    queryKey: [CLAVE_LOTE, lote.id, "filas", clase, pagina],
    queryFn: () =>
      leer(
        api.importacion.lotes[":id"].filas.$get({
          param,
          query: { pagina: String(pagina), tamano: String(TAMANO), ...(clase && { clase }) },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  const refrescar = async () => {
    await cliente.invalidateQueries({ queryKey: [CLAVE_LOTE, lote.id] });
    await cliente.invalidateQueries({ queryKey: [CLAVE_LOTES] });
  };

  /** Llama a /aplicar hasta terminar; si otra pestaña tiene el lote, espera y vuelve a intentar. */
  const seguirAplicando = async () => {
    if (aplicando.current) return;
    aplicando.current = true;
    try {
      for (;;) {
        const a = await leer(api.importacion.lotes[":id"].aplicar.$post({ param }));
        setAvance(a);
        if (a.estado !== "aplicando") break;
        if (a.ocupado) await new Promise((r) => setTimeout(r, 3000));
      }
    } finally {
      aplicando.current = false;
      await refrescar();
    }
  };
  const aprobar = useMutation({
    mutationFn: async () => {
      const a = await leer(api.importacion.lotes[":id"].aprobar.$post({ param }));
      setAvance(a);
      if (a.estado === "aplicando") await seguirAplicando();
    },
    onSettled: refrescar,
  });
  const retomar = useMutation({ mutationFn: seguirAplicando });
  const cancelar = useMutation({
    mutationFn: () => leer(api.importacion.lotes[":id"].cancelar.$post({ param })),
    onSuccess: refrescar,
  });
  const reporte = useMutation({
    mutationFn: () => leer(api.importacion.lotes[":id"].reporte.$post({ param })),
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener"),
  });

  // Un lote que quedó a medio aplicar se retoma al abrirlo (guía §4).
  const { mutate: retomarLote } = retomar;
  useEffect(() => {
    if (lote.estado === "aplicando") retomarLote();
  }, [lote.estado, retomarLote]);

  const totalPaginas = filas.data ? Math.max(1, Math.ceil(filas.data.total / TAMANO)) : 1;
  const enProceso = aprobar.isPending || retomar.isPending;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Revisión y aprobación</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={clase === undefined ? "secondary" : "outline"}
              onClick={() => {
                setClase(undefined);
                setPagina(1);
              }}
            >
              Todas ({lote.total})
            </Button>
            {CLASES_FILA.map((c) => (
              <Button
                key={c}
                size="sm"
                variant={clase === c ? "secondary" : "outline"}
                onClick={() => {
                  setClase(c);
                  setPagina(1);
                }}
              >
                {ETIQUETAS_CLASE[c]} ({lote.conteos[c] ?? 0})
              </Button>
            ))}
          </div>
          {lote.pendientes > 0 && lote.estado === "listo" && (
            <Alert>
              <AlertDescription>
                {lote.pendientes} filas esperan una decisión (posibles duplicados o conflictos): ninguna pieza se
                fusiona sin que alguien lo decida.
              </AlertDescription>
            </Alert>
          )}
          <ErrorDe error={aprobar.error ?? retomar.error ?? cancelar.error ?? reporte.error} />
          {(enProceso || lote.estado === "aplicando") && avance && (
            <p className="text-sm">
              Aplicando: {avance.aplicadas} de {avance.aplicadas + avance.porAplicar} filas…
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {lote.estado === "listo" && (
              <Button onClick={() => aprobar.mutate()} disabled={enProceso || lote.pendientes > 0}>
                Aprobar y aplicar
              </Button>
            )}
            {lote.estado === "aplicando" && !enProceso && (
              <Button onClick={() => retomar.mutate()}>Seguir aplicando</Button>
            )}
            {lote.estado === "listo" && puede("importacion:aprobar") && (
              <Button variant="outline" onClick={() => cancelar.mutate()} disabled={enProceso || cancelar.isPending}>
                Cancelar el lote
              </Button>
            )}
            <Button variant="outline" onClick={() => reporte.mutate()} disabled={reporte.isPending}>
              Descargar reporte de errores
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fila</TableHead>
              <TableHead>Denominación</TableHead>
              <TableHead>Clasificación</TableHead>
              <TableHead>Observaciones</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.data?.items.map((f) => (
              <TableRow key={f.numero} className="align-top">
                <TableCell>{f.numero}</TableCell>
                <TableCell>
                  {f.denominacion ?? <span className="text-muted-foreground">—</span>}
                  <span className="block text-xs text-muted-foreground">{f.identificadores.join(" · ")}</span>
                </TableCell>
                <TableCell className="space-y-1">
                  {f.clase && <Badge variant="outline">{ETIQUETAS_CLASE[f.clase]}</Badge>}
                  {f.resultado && (
                    <span className="block text-xs">
                      {f.resultado}
                      {f.resultadoPiezaId && (
                        <>
                          {" · "}
                          <Link to={`/piezas/${f.resultadoPiezaId}`} className="underline">
                            ver pieza
                          </Link>
                        </>
                      )}
                    </span>
                  )}
                  {(f.clase === "duplicado" || f.clase === "conflicto") && (
                    <Decision lote={lote} fila={f} onDecidida={refrescar} />
                  )}
                </TableCell>
                <TableCell className="text-xs">
                  {f.observaciones.map((o, i) => (
                    <p key={i}>
                      <span className="text-muted-foreground">{o.campo}:</span> {o.mensaje}
                    </p>
                  ))}
                </TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" onClick={() => setAbierta(f.numero)}>
                    Ver
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {filas.data && totalPaginas > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </Button>
          <span>
            Página {pagina} de {totalPaginas}
          </span>
          <Button variant="outline" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina(pagina + 1)}>
            Siguiente
          </Button>
        </div>
      )}
      {abierta !== null && <DetalleFila loteId={lote.id} numero={abierta} onCerrar={() => setAbierta(null)} />}
    </div>
  );
}

type FilaLeida = z.infer<typeof FilaLote>;

/** La decisión sobre un posible duplicado o un conflicto (RF-33): crear, actualizar una candidata o descartar. */
function Decision({ lote, fila, onDecidida }: { lote: LoteLeido; fila: FilaLeida; onDecidida: () => Promise<void> }) {
  const { puede } = useSesion();
  const decidir = useMutation({
    mutationFn: (valor: string) => {
      const [decision, pieza] = valor.split(":") as ["crear" | "actualizar" | "descartar", string | undefined];
      return leer(
        api.importacion.lotes[":id"].filas[":numero"].decision.$put({
          param: { id: lote.id, numero: String(fila.numero) },
          json: { decision, piezaId: pieza ? Number(pieza) : null },
        }),
      );
    },
    onSuccess: onDecidida,
  });
  const actual = fila.decision ? `${fila.decision}${fila.decisionPiezaId ? `:${fila.decisionPiezaId}` : ""}` : "";
  return (
    <div className="space-y-1 text-xs">
      {fila.candidatos.map((c, i) => (
        <p key={i} className="text-muted-foreground">
          {c.criterio}
          {c.piezaId ? (
            <>
              {" · "}
              <Link to={`/piezas/${c.piezaId}`} className="underline">
                {c.denominacion ?? `pieza ${c.piezaId}`}
              </Link>
            </>
          ) : (
            c.fila && ` (fila ${c.fila})`
          )}
        </p>
      ))}
      <NativeSelect
        aria-label={`Decisión sobre la fila ${fila.numero}`}
        value={actual}
        disabled={!puede("importacion:aprobar") || lote.estado !== "listo" || decidir.isPending}
        onChange={(e) => e.target.value && decidir.mutate(e.target.value)}
      >
        <NativeSelectOption value="">Por decidir…</NativeSelectOption>
        <NativeSelectOption value="crear">Crear una pieza nueva</NativeSelectOption>
        {fila.candidatos
          .filter((c) => c.piezaId)
          .map((c) => (
            <NativeSelectOption key={c.piezaId} value={`actualizar:${c.piezaId}`}>
              Actualizar «{c.denominacion}»
            </NativeSelectOption>
          ))}
        <NativeSelectOption value="descartar">Descartar la fila</NativeSelectOption>
      </NativeSelect>
      {decidir.error && <p className="text-destructive">{decidir.error.message}</p>}
    </div>
  );
}

/** Qué cambiaría en la pieza, campo por campo (RF-35), y los datos de origen de la fila (RF-37). */
function DetalleFila({ loteId, numero, onCerrar }: { loteId: string; numero: number; onCerrar: () => void }) {
  const detalle = useQuery({
    queryKey: [CLAVE_LOTE, loteId, "fila", numero],
    queryFn: () =>
      leer(api.importacion.lotes[":id"].filas[":numero"].$get({ param: { id: loteId, numero: String(numero) } })),
  });
  const d = detalle.data;
  return (
    <Dialog open onOpenChange={(a) => !a && onCerrar()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Fila {numero}</DialogTitle>
        </DialogHeader>
        <ErrorDe error={detalle.error} />
        {d && (
          <div className="space-y-4 text-sm">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campo</TableHead>
                  <TableHead>En la pieza</TableHead>
                  <TableHead>En el archivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.cambios.map((c) => (
                  <TableRow key={c.campo} className={c.actual !== c.entrante && c.entrante ? "bg-muted/50" : ""}>
                    <TableCell className="text-muted-foreground">{c.campo}</TableCell>
                    <TableCell className="whitespace-pre-line">{c.actual ?? "—"}</TableCell>
                    <TableCell className="whitespace-pre-line">{c.entrante ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {d.origen.length > 0 && (
              <section>
                <h3 className="mb-1 font-semibold">Datos de origen</h3>
                <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[14rem_1fr]">
                  {d.origen.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="whitespace-pre-line">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
