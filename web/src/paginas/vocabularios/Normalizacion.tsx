// Normalización de valores históricos (RF-21): los valores de un campo con tesauro que no coinciden con ningún término.
// Se les asigna un término, uno por uno o en lote, y el texto original sigue consultable en la ficha.
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { CONFIANZA_SEGURA, MAXIMO_VALOR_NORMALIZACION } from "@matp/esquemas";
import { Sparkles } from "lucide-react";
import { useSearchParams } from "react-router";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import { Casilla, CLAVES, ErrorDe, useAlGuardar, useCampos } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const TAMANO = 50;

/** Como la API manda cada valor al modelo: en una línea, sin espacios repetidos (así se emparejan las propuestas). */
const enUnaLinea = (v: string) => v.replace(/\s+/g, " ").trim();

export function Normalizacion() {
  const campos = useCampos();
  const [params, setParams] = useSearchParams();
  const conTesauro = campos.data?.filter((c) => c.tipo === "termino" && c.tesauroId !== null && c.activo) ?? [];
  const campo = conTesauro.find((c) => String(c.id) === params.get("campo")) ?? conTesauro[0];

  if (campos.error) return <ErrorDe error={campos.error} />;
  if (!campos.data) return <p className="text-muted-foreground">Cargando…</p>;
  if (!campo)
    return (
      <p className="rounded-md border p-4 text-sm text-muted-foreground">
        Ningún campo de la ficha tiene un tesauro asociado. Asócialo en Configuración › Campos de la ficha.
      </p>
    );

  return (
    <div className="space-y-4">
      <Field className="max-w-sm">
        <FieldLabel htmlFor="campo">Campo</FieldLabel>
        <NativeSelect id="campo" value={campo.id} onChange={(e) => setParams({ campo: e.target.value })}>
          {conTesauro.map((c) => (
            <NativeSelectOption key={c.id} value={c.id}>
              {c.etiqueta}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <ValoresDeCampo key={campo.id} campoId={campo.id} tesauroId={campo.tesauroId!} />
    </div>
  );
}

function ValoresDeCampo({ campoId, tesauroId }: { campoId: number; tesauroId: number }) {
  const [pagina, setPagina] = useState(1);
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [termino, setTermino] = useState<TerminoElegido | null>(null);
  const alGuardar = useAlGuardar(CLAVES.normalizacion, CLAVES.terminos);
  const valores = useQuery({
    queryKey: [CLAVES.normalizacion, campoId, pagina],
    queryFn: () =>
      leer(
        api.vocabularios.normalizacion.$get({
          query: { campoId: String(campoId), pagina: String(pagina), tamano: String(TAMANO) },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  const asignar = useMutation({
    mutationFn: (datos: { terminoId: number; valores: string[] }) =>
      leer(api.vocabularios.normalizacion.$post({ json: { campoId, ...datos } })),
    onSuccess: async ({ piezas }, datos) => {
      setElegidos((actuales) => actuales.filter((v) => !datos.valores.includes(v)));
      await alGuardar(`${piezas} pieza(s) vinculadas al término; el texto original se conserva`);
    },
  });
  // EI-07: la IA propone un término existente para los valores sin coincidencia exacta; quien normaliza decide.
  const { sesion } = useSesion();
  const proponer = useMutation({
    mutationFn: (pedidos: string[]) =>
      leer(api.ia.normalizacion.sugerencias.$post({ json: { campoId, valores: pedidos } })),
  });
  const sinExacta = valores.data?.items.filter((v) => !v.sugerido).map((v) => v.valor) ?? [];
  // Un valor larguísimo suele ser texto pegado por error: no se manda a la IA.
  const pedibles = sinExacta.filter((v) => v.length <= MAXIMO_VALOR_NORMALIZACION);
  const porValor = new Map(proponer.data?.items.map((i) => [i.valor, i]));
  const propuestaDe = (valor: string) => porValor.get(enUnaLinea(valor));
  // Solo cuentan las propuestas de valores que siguen en la lista (al asignar, la lista se renueva).
  const originales = new Map<string, string[]>();
  for (const v of sinExacta) originales.set(enUnaLinea(v), [...(originales.get(enUnaLinea(v)) ?? []), v]);
  const vigentes = (proponer.data?.items ?? []).filter((i) => originales.has(i.valor));
  // Las seguras, agrupadas por término: la normalización asigna un término a varios valores por llamada.
  const seguras = new Map<number, { etiqueta: string; valores: string[] }>();
  for (const i of vigentes)
    if (i.termino && i.confianza >= CONFIANZA_SEGURA) {
      const grupo = seguras.get(i.termino.id) ?? { etiqueta: i.termino.etiqueta, valores: [] };
      seguras.set(i.termino.id, { ...grupo, valores: [...grupo.valores, ...(originales.get(i.valor) ?? [])] });
    }
  const totalSeguras = [...seguras.values()].reduce((n, g) => n + g.valores.length, 0);
  const proponibles = vigentes.filter((i) => i.termino).length;
  const asignarSeguras = async () => {
    const resumen = [...seguras.values()].map((g) => `${g.etiqueta} ← ${g.valores.join(", ")}`).join("\n");
    // Quien normaliza ve qué se asignará antes de que se escriba: la confianza del modelo no es una garantía.
    if (
      !window.confirm(
        `Se asignarán ${totalSeguras} valor(es):\n${resumen}\n\nEl texto original se conserva. ¿Continuar?`,
      )
    )
      return;
    try {
      for (const [terminoId, g] of seguras) await asignar.mutateAsync({ terminoId, valores: g.valores });
    } catch {
      // El error ya se muestra en la pantalla; los grupos que faltan se pueden reintentar.
    }
  };
  const mensajeIa = !proponer.data
    ? ""
    : proponibles === 0
      ? "La IA no encontró un término equivalente para estos valores."
      : `${proponibles} ${proponibles === 1 ? "propuesta" : "propuestas"}, ${totalSeguras} ${totalSeguras === 1 ? "segura" : "seguras"}.`;
  const alternar = (valor: string, marcado: boolean) =>
    setElegidos((actuales) => (marcado ? [...actuales, valor] : actuales.filter((v) => v !== valor)));
  // La selección es de la página que se ve: al cambiar de página se vacía, para no asignar valores ocultos.
  const irA = (p: number) => {
    setPagina(p);
    setElegidos([]);
    proponer.reset(); // las propuestas son de los valores de la página que se veía
  };
  const totalPaginas = valores.data ? Math.max(1, Math.ceil(valores.data.total / TAMANO)) : 1;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <ErrorDe error={valores.error} />
        {valores.data?.total === 0 && (
          <p className="rounded-md border p-4 text-sm text-muted-foreground">
            Todos los valores de este campo ya tienen un término.
          </p>
        )}
        {sesion?.ia && pedibles.length > 0 && (
          <div className="space-y-2 rounded-md border border-dashed p-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                // `aria-disabled` y no `disabled`: el botón sigue en el orden del teclado mientras trabaja.
                aria-disabled={proponer.isPending}
                onClick={() => !proponer.isPending && proponer.mutate(pedibles)}
              >
                <Sparkles data-icon="inline-start" /> {proponer.isPending ? "Buscando…" : "Sugerir término con IA"}
              </Button>
              <span className="text-muted-foreground">
                {sinExacta.length} valor(es) de esta página sin coincidencia exacta. La IA solo propone términos que ya
                existen; tú decides cuáles asignar.
              </span>
              {totalSeguras > 0 && (
                <Button size="sm" disabled={asignar.isPending} onClick={() => void asignarSeguras()}>
                  Asignar las {totalSeguras} seguras
                </Button>
              )}
            </div>
            <ErrorDe error={proponer.error} />
            {/* Región de estado: anuncia el resultado una vez. */}
            <p role="status" className="text-muted-foreground">
              {mensajeIa}
            </p>
            {proponer.data?.truncado && (
              <p className="text-xs text-destructive">
                El tesauro tiene más términos de los que la IA puede ver: un «ningún término equivalente» puede no ser
                cierto. Búscalo a mano antes de crear uno nuevo.
              </p>
            )}
          </div>
        )}
        {Boolean(valores.data?.total) && (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Valor histórico</TableHead>
                  <TableHead>Piezas</TableHead>
                  <TableHead>Sugerencia</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {valores.data?.items.map((v) => (
                  <TableRow key={v.valor}>
                    <TableCell>
                      <Casilla
                        aria-label={`Elegir «${v.valor}»`}
                        checked={elegidos.includes(v.valor)}
                        onChange={(e) => alternar(v.valor, e.target.checked)}
                      >
                        {null}
                      </Casilla>
                    </TableCell>
                    <TableCell className="font-medium whitespace-normal">{v.valor}</TableCell>
                    <TableCell>{v.piezas}</TableCell>
                    <TableCell>
                      {!v.sugerido && propuestaDe(v.valor)?.termino && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={asignar.isPending}
                            title={propuestaDe(v.valor)!.motivo || undefined}
                            onClick={() =>
                              asignar.mutate({ terminoId: propuestaDe(v.valor)!.termino!.id, valores: [v.valor] })
                            }
                          >
                            <Sparkles data-icon="inline-start" /> Asignar «{propuestaDe(v.valor)!.termino!.etiqueta}»
                          </Button>
                          <Badge variant="outline">{Math.round(propuestaDe(v.valor)!.confianza * 100)} %</Badge>
                        </div>
                      )}
                      {!v.sugerido && propuestaDe(v.valor) !== undefined && !propuestaDe(v.valor)!.termino && (
                        <span className="text-xs text-muted-foreground">Ningún término equivalente</span>
                      )}
                      {v.sugerido && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={asignar.isPending}
                          onClick={() => asignar.mutate({ terminoId: v.sugerido!.id, valores: [v.valor] })}
                        >
                          Asignar «{v.sugerido.etiqueta}»
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {valores.data && totalPaginas > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
            <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => irA(pagina - 1)}>
              Anterior
            </Button>
            <span>
              Página {pagina} de {totalPaginas}
            </span>
            <Button variant="outline" size="sm" disabled={pagina >= totalPaginas} onClick={() => irA(pagina + 1)}>
              Siguiente
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Asignar en lote</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {elegidos.length ? (
              <>
                {elegidos.length} valor(es) elegido(s):{" "}
                {elegidos.map((v) => (
                  <Badge key={v} variant="secondary" className="mr-1">
                    {v}
                  </Badge>
                ))}
              </>
            ) : (
              "Marca los valores de la lista que corresponden a un mismo término."
            )}
          </p>
          <BuscadorTermino tesauroId={tesauroId} elegido={termino} onElegir={setTermino} etiqueta="Término a asignar" />
          <ErrorDe error={asignar.error} />
          <Button
            disabled={!termino || !elegidos.length || asignar.isPending}
            onClick={() => termino && asignar.mutate({ terminoId: termino.id, valores: elegidos })}
          >
            Asignar a {elegidos.length} valor(es)
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
