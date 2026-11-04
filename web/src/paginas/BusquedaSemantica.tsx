// Búsqueda por significado (RIA-02): piezas parecidas a lo que se describe, aunque no compartan las palabras. Solo
// encuentra las piezas que ya están en el índice de IA (Configuración › Índice de IA).
import { type FormEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ErrorDe } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

export function BusquedaSemantica() {
  const { sesion, puede } = useSesion();
  const [q, setQ] = useState("");
  const resultado = useQuery({
    queryKey: ["busqueda-semantica", q],
    queryFn: () => leer(api.ia.busqueda.$get({ query: { q } })),
    enabled: q.length >= 3,
  });
  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setQ(String(new FormData(e.currentTarget).get("q") ?? "").trim());
  };

  if (!sesion?.ia || !puede("consulta:ver"))
    return (
      <Alert>
        <AlertDescription>La búsqueda por significado no está habilitada.</AlertDescription>
      </Alert>
    );

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-semibold">Búsqueda por significado</h1>
      <p className="text-sm text-muted-foreground">
        Describe lo que buscas con tus palabras, por ejemplo «máscaras usadas en danzas del altiplano». Encuentra piezas
        parecidas aunque no tengan esas palabras exactas.
      </p>
      <form onSubmit={buscar} className="flex gap-2">
        <Input name="q" defaultValue={q} placeholder="¿Qué buscas?" className="flex-1" />
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
      </form>
      <ErrorDe error={resultado.error} />
      {resultado.data && resultado.data.sinIndexar > 0 && (
        <p className="text-sm text-muted-foreground">
          {resultado.data.sinIndexar} piezas todavía no están en el índice y no aparecen aquí.
        </p>
      )}
      {resultado.data && (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Denominación</TableHead>
                <TableHead>Identificadores</TableHead>
                <TableHead className="text-right">Parecido</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resultado.data.items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link to={`/piezas/${p.id}`} className="hover:underline">
                      {p.denominacion}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">{p.identificadores ?? "—"}</TableCell>
                  <TableCell className="text-right">{Math.round(p.similitud * 100)} %</TableCell>
                </TableRow>
              ))}
              {!resultado.data.items.length && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    No hay piezas parecidas en el índice.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
