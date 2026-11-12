// Dos piezas lado a lado, dato por dato, con lo que difiere marcado: sirve para detectar un registro duplicado y para
// la curación. Solo lee: usa la misma ficha de consulta (RF-44), así que respeta lo que el rol no ve (RF-57).
import { type FormEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImageOff, Search } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { CLAVES, ErrorDe, useCampos, useDiccionarios } from "@/componentes/comunes";
import { Encabezado } from "@/componentes/Encabezado";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";
import { useAdjuntos } from "./ficha/Adjuntos";
import { etiquetasDe, type FilaDeFicha, filasDeFicha } from "./ficha/filas";

type Lado = "a" | "b";

function useLado(id: string | null) {
  const { ve } = useSesion();
  const ficha = useQuery({
    queryKey: [CLAVES.pieza, id],
    queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id: id! } })),
    enabled: id !== null,
  });
  const adjuntos = useAdjuntos(Number(id), id !== null && ve("fotos"));
  return { ficha, foto: adjuntos.data?.fotos.find((f) => f.principal) ?? adjuntos.data?.fotos[0] };
}

export function CompararPiezas() {
  const [params, setParams] = useSearchParams();
  const { ve } = useSesion();
  const ids = { a: params.get("a"), b: params.get("b") };
  const [soloDiferencias, setSoloDiferencias] = useState(false);
  const campos = useCampos();
  const diccionarios = useDiccionarios();
  const lados = { a: useLado(ids.a), b: useLado(ids.b) };

  const poner = (lado: Lado, id: string | null) => {
    const nuevos = new URLSearchParams(params);
    if (id) nuevos.set(lado, id);
    else nuevos.delete(lado);
    setParams(nuevos, { replace: true });
  };

  const etiquetas = etiquetasDe(diccionarios.data);
  const grupos = (lado: Lado) => {
    const f = lados[lado].ficha.data;
    if (!f || !campos.data) return [];
    return [
      {
        grupo: null,
        filas: [
          { clave: "denominacion", etiqueta: "Denominación", valor: f.denominacion },
          ...(ve("identificadores")
            ? [
                {
                  clave: "identificadores",
                  etiqueta: "Identificadores",
                  valor: f.identificadores.map((i) => `${i.tipo}: ${i.valorOriginal}`).join("\n") || null,
                },
              ]
            : []),
          ...(ve("estado") ? [{ clave: "estado", etiqueta: "Estado", valor: f.estado?.nombre ?? null }] : []),
        ] satisfies FilaDeFicha[],
      },
      ...filasDeFicha(f, campos.data, etiquetas, ve),
    ];
  };
  // Las filas de las dos piezas, emparejadas por campo. Un campo condicional puede estar solo en una.
  const deA = grupos("a");
  const deB = grupos("b");
  const nombres = [...new Set([...deA, ...deB].map((g) => g.grupo))];
  const tabla = nombres.map((grupo) => {
    const filasA = deA.filter((g) => g.grupo === grupo).flatMap((g) => g.filas);
    const filasB = deB.filter((g) => g.grupo === grupo).flatMap((g) => g.filas);
    const claves = [...new Set([...filasA, ...filasB].map((f) => f.clave))];
    return {
      grupo,
      filas: claves.map((clave) => {
        const a = filasA.find((f) => f.clave === clave);
        const b = filasB.find((f) => f.clave === clave);
        return {
          clave,
          etiqueta: (a ?? b)!.etiqueta,
          a: a?.valor ?? null,
          b: b?.valor ?? null,
          distinto: (a?.valor ?? null) !== (b?.valor ?? null),
        };
      }),
    };
  });
  const ambas = Boolean(lados.a.ficha.data && lados.b.ficha.data);
  const total = tabla.reduce((n, g) => n + g.filas.length, 0);
  const distintos = tabla.reduce((n, g) => n + g.filas.filter((f) => f.distinto).length, 0);

  return (
    <div className="space-y-4">
      <Encabezado
        titulo="Comparar piezas"
        descripcion="Dos piezas lado a lado, dato por dato. Lo que no coincide queda resaltado: útil para detectar si una pieza se registró dos veces."
      />
      <ErrorDe error={campos.error ?? lados.a.ficha.error ?? lados.b.ficha.error} />

      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((lado) => {
          const f = lados[lado].ficha.data;
          const foto = lados[lado].foto;
          if (!ids[lado])
            return <Elegir key={lado} excluir={ids[lado === "a" ? "b" : "a"]} alElegir={(id) => poner(lado, id)} />;
          return (
            <Card key={lado} className="overflow-hidden pt-0">
              <div className="grid aspect-[4/3] place-items-center bg-muted">
                {foto ? (
                  <img
                    src={foto.url}
                    alt={foto.descripcion ?? f?.denominacion ?? ""}
                    className="size-full object-contain"
                  />
                ) : (
                  <span className="grid justify-items-center gap-1 text-xs text-muted-foreground">
                    <ImageOff className="size-7" />
                    Sin fotografía
                  </span>
                )}
              </div>
              <CardContent className="space-y-2">
                {f ? (
                  <>
                    <h2 className="font-heading text-lg font-semibold text-balance">
                      <Link to={`/piezas/${f.id}`} className="hover:underline">
                        {f.denominacion}
                      </Link>
                    </h2>
                    <div className="flex flex-wrap gap-1">
                      {f.estado && <Badge variant="secondary">{f.estado.nombre}</Badge>}
                      {f.bajaEn && <Badge variant="destructive">Dada de baja</Badge>}
                      {f.identificadores.map((i) => (
                        <Badge key={i.id} variant="outline">
                          {i.tipo}: {i.valorOriginal}
                        </Badge>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Cargando…</p>
                )}
                <Button variant="outline" size="sm" onClick={() => poner(lado, null)}>
                  Cambiar esta pieza
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {ambas && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              {distintos === 0 ? (
                "Todos los datos coinciden."
              ) : (
                <>
                  <span className="font-medium">
                    {distintos} de {total} datos
                  </span>{" "}
                  no coinciden.
                </>
              )}
            </p>
            <Button
              variant={soloDiferencias ? "secondary" : "outline"}
              size="sm"
              aria-pressed={soloDiferencias}
              onClick={() => setSoloDiferencias(!soloDiferencias)}
            >
              Ver solo las diferencias
            </Button>
          </div>
          <Card className="gap-0 py-0">
            {tabla.map((g) => {
              const filas = soloDiferencias ? g.filas.filter((f) => f.distinto) : g.filas;
              if (!filas.length) return null;
              return (
                <section key={g.grupo ?? ""} className="border-b last:border-0">
                  {g.grupo && <h2 className="bg-muted/60 px-4 py-2 text-sm font-semibold">{g.grupo}</h2>}
                  <dl className="divide-y text-sm">
                    {filas.map((f) => (
                      <div key={f.clave} className="grid gap-x-4 gap-y-1 px-4 py-2 md:grid-cols-[11rem_1fr_1fr]">
                        <dt className="text-muted-foreground">
                          {f.etiqueta}
                          {f.distinto && <span className="sr-only"> (no coincide)</span>}
                        </dt>
                        {[f.a, f.b].map((v, i) => (
                          <dd
                            key={i}
                            className={cn(
                              "min-w-0 rounded px-2 py-0.5 break-words whitespace-pre-line",
                              f.distinto && "bg-atencion/25 font-medium",
                            )}
                          >
                            {v ?? <span className="font-normal text-muted-foreground">—</span>}
                          </dd>
                        ))}
                      </div>
                    ))}
                  </dl>
                </section>
              );
            })}
          </Card>
        </>
      )}
    </div>
  );
}

/** El lado vacío: se busca la otra pieza por código o por nombre. */
function Elegir({ excluir, alElegir }: { excluir: string | null; alElegir: (id: string) => void }) {
  const [q, setQ] = useState("");
  const resultados = useQuery({
    queryKey: [CLAVES.piezas, "para-comparar", q],
    queryFn: () => leer(api.consulta.piezas.$get({ query: { q, pagina: "1", tamano: "8" } })),
    enabled: q.length > 0,
  });
  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setQ(String(new FormData(e.currentTarget).get("q") ?? "").trim());
  };
  const items = resultados.data?.items.filter((p) => String(p.id) !== excluir) ?? [];

  return (
    <Card>
      <CardContent className="space-y-3">
        <h2 className="font-heading text-base font-semibold">Elige la pieza con la que comparar</h2>
        <form onSubmit={buscar} className="flex gap-2">
          <Input name="q" type="search" aria-label="Código o nombre de la pieza" placeholder="Código o nombre…" />
          <Button type="submit" variant="secondary">
            <Search data-icon="inline-start" /> Buscar
          </Button>
        </form>
        <ErrorDe error={resultados.error} />
        {q && resultados.isPending && <p className="text-sm text-muted-foreground">Buscando…</p>}
        {resultados.data && !items.length && (
          <p className="text-sm text-muted-foreground">Ninguna pieza coincide con «{q}».</p>
        )}
        <ul className="divide-y">
          {items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => alElegir(String(p.id))}
                className="flex w-full items-center gap-3 rounded px-1 py-2 text-left text-sm transition-colors duration-150 hover:bg-muted/60"
              >
                {p.miniatura ? (
                  <img src={p.miniatura} alt="" className="size-10 shrink-0 rounded bg-muted object-cover" />
                ) : (
                  <span className="grid size-10 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
                    <ImageOff className="size-4" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.denominacion}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.identificadores.map((i) => i.valor).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
