// La auditoría completa (RNF-11), de lo más reciente a lo más antiguo, con filtros combinables. Los filtros viven en la
// URL, como en la búsqueda de piezas. Solo se lee: nadie la edita (la BD lo impide).
import type { FormEvent } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { Cambios, OPERACIONES, Operacion } from "@/componentes/Auditoria";
import { ErrorDe } from "@/componentes/comunes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const TAMANO = 50;
const FILTROS = ["entidad", "registroId", "usuarioId", "operacion", "desde", "hasta"] as const;
const ENTIDADES = [
  "pieza",
  "usuario",
  "rol",
  "coleccion",
  "ubicacion",
  "campo_ficha",
  "tipo_identificador",
  "regimen_tenencia",
  "tesauro",
  "termino",
  "diccionario",
  "valor_diccionario",
  "institucion",
  "regla_importacion",
];

export function Auditoria() {
  const { puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const filtros = Object.fromEntries(FILTROS.flatMap((f) => (params.get(f) ? [[f, params.get(f)!]] : [])));
  const pagina = Number(params.get("pagina") ?? 1);
  const usuarios = useQuery({ queryKey: ["usuarios"], queryFn: () => leer(api.acceso.usuarios.$get()) });
  const { data, error, isFetching } = useQuery({
    queryKey: ["auditoria", filtros, pagina],
    queryFn: () => leer(api.auditoria.$get({ query: { ...filtros, pagina: String(pagina), tamano: String(TAMANO) } })),
    placeholderData: keepPreviousData,
  });

  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    const nuevos = new URLSearchParams();
    for (const f of FILTROS) {
      const v = String(datos.get(f) ?? "").trim();
      if (v) nuevos.set(f, v);
    }
    setParams(nuevos);
  };
  const irA = (p: number) => {
    const nuevos = new URLSearchParams(params);
    nuevos.set("pagina", String(p));
    setParams(nuevos);
  };
  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / TAMANO)) : 1;
  const selector = (nombre: string, etiqueta: string, opciones: [string, string][]) => (
    <NativeSelect
      key={`${nombre}-${opciones.length}`}
      name={nombre}
      aria-label={etiqueta}
      defaultValue={filtros[nombre] ?? ""}
      className="w-48"
    >
      <NativeSelectOption value="">{etiqueta}</NativeSelectOption>
      {opciones.map(([v, t]) => (
        <NativeSelectOption key={v} value={v}>
          {t}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );

  return (
    <div className="space-y-4">
      <form onSubmit={buscar} className="flex flex-wrap items-center gap-2" key={params.toString()}>
        {selector(
          "entidad",
          "Cualquier registro",
          ENTIDADES.map((e) => [e, e]),
        )}
        <Input name="registroId" defaultValue={filtros.registroId} placeholder="Id del registro" className="w-36" />
        {selector("usuarioId", "Cualquier usuario", usuarios.data?.map((u) => [u.id, u.nombre]) ?? [])}
        {selector("operacion", "Cualquier operación", Object.entries(OPERACIONES))}
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          Desde <Input type="date" name="desde" defaultValue={filtros.desde} className="w-40" />
        </label>
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          Hasta <Input type="date" name="hasta" defaultValue={filtros.hasta} className="w-40" />
        </label>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
        {puede("seguridad:exportar") && (
          // Los mismos filtros, sin paginar: se descarga lo mismo que se ve.
          <Button variant="outline" asChild>
            <a href={`/api/auditoria/exportar?${new URLSearchParams(filtros).toString()}`}>Descargar CSV</a>
          </Button>
        )}
      </form>

      <ErrorDe error={error} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Operación</TableHead>
              <TableHead>Registro</TableHead>
              <TableHead>Cambios</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.items.map((r) => (
              <TableRow key={r.id} className="align-top">
                <TableCell className="w-56">
                  <Operacion registro={r} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {r.entidad} #{r.registroId}
                </TableCell>
                <TableCell>
                  <Cambios registro={r} />
                </TableCell>
              </TableRow>
            ))}
            {data?.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-muted-foreground">
                  No hay registros que coincidan.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {data && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {data.total} registros{isFetching && " · actualizando…"}
          </span>
          <div className="flex items-center gap-2">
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
        </div>
      )}
    </div>
  );
}
