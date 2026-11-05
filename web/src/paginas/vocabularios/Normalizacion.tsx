// Normalización de valores históricos (RF-21): los valores de un campo con tesauro que no coinciden con ningún término.
// Se les asigna un término, uno por uno o en lote, y el texto original sigue consultable en la ficha.
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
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

const TAMANO = 50;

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
  const alternar = (valor: string, marcado: boolean) =>
    setElegidos((actuales) => (marcado ? [...actuales, valor] : actuales.filter((v) => v !== valor)));
  // La selección es de la página que se ve: al cambiar de página se vacía, para no asignar valores ocultos.
  const irA = (p: number) => {
    setPagina(p);
    setElegidos([]);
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
