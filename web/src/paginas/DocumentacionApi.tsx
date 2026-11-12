// La documentación de la API (RNF-15), leída del OpenAPI que publica el propio servidor: siempre coincide con el código.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorDe } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSesion } from "@/lib/sesion";

interface OpenApi {
  info: { title: string; version: string };
  paths: Record<string, Record<string, { summary?: string; tags?: string[] }>>;
}

export function DocumentacionApi() {
  const { puede } = useSesion();
  const [filtro, setFiltro] = useState("");
  const doc = useQuery({
    queryKey: ["openapi"],
    queryFn: async () => {
      const res = await fetch("/api/openapi.json");
      if (!res.ok) throw new Error(`No se pudo leer la documentación (HTTP ${res.status})`);
      return (await res.json()) as OpenApi;
    },
    staleTime: Infinity,
    enabled: puede("configuracion:ver"),
  });
  const grupos = useMemo(() => {
    const porTema = new Map<string, { metodo: string; ruta: string; resumen: string }[]>();
    const buscado = filtro.trim().toLowerCase();
    for (const [ruta, operaciones] of Object.entries(doc.data?.paths ?? {}))
      for (const [metodo, op] of Object.entries(operaciones)) {
        const resumen = op.summary ?? "";
        if (buscado && !`${ruta} ${resumen}`.toLowerCase().includes(buscado)) continue;
        const tema = op.tags?.[0] ?? "general";
        porTema.set(tema, [...(porTema.get(tema) ?? []), { metodo: metodo.toUpperCase(), ruta, resumen }]);
      }
    return [...porTema].sort(([a], [b]) => a.localeCompare(b, "es"));
  }, [doc.data, filtro]);

  if (!puede("configuracion:ver"))
    return (
      <Alert>
        <AlertDescription>No tienes permiso para ver esta documentación.</AlertDescription>
      </Alert>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Documentación de la API</h1>
          <p className="max-w-[72ch] text-sm text-pretty text-muted-foreground">
            Para el equipo técnico: las operaciones que otros programas pueden pedirle al sistema. La genera el propio
            servidor.{" "}
            <a href="/api/openapi.json" className="underline">
              Ver el OpenAPI en JSON
            </a>
          </p>
        </div>
        <Input
          type="search"
          aria-label="Filtrar las rutas"
          placeholder="Filtrar por ruta o descripción…"
          className="sm:max-w-xs"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
      </div>
      <ErrorDe error={doc.error} />
      {grupos.map(([tema, rutas]) => (
        <section key={tema} className="space-y-2">
          <h2 className="font-heading text-base font-semibold capitalize">{tema}</h2>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Método</TableHead>
                  <TableHead>Ruta</TableHead>
                  <TableHead>Qué hace</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rutas.map((r) => (
                  <TableRow key={`${r.metodo} ${r.ruta}`}>
                    <TableCell>
                      <Badge variant={r.metodo === "GET" ? "secondary" : "outline"}>{r.metodo}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs whitespace-normal">{r.ruta}</TableCell>
                    <TableCell className="whitespace-normal">{r.resumen}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ))}
    </div>
  );
}
