// Búsqueda de piezas por código o por texto, paginada (RF-41, RF-42), con los filtros de trabajo: estado (RF-22), sin
// código I (RF-06), incompletas (RF-27) y en curación (RF-40). Los filtros viven en la URL, así que una búsqueda se puede
// compartir o recargar.
// PROTOTIPO DE ARQUITECTURA: faltan los filtros por atributos y por tesauro (RF-42, RF-43) y la exportación (RF-48).
import { type FormEvent } from "react";
import { ETIQUETAS_REVISION, REVISIONES } from "@matp/esquemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { CLAVES, useCampos, useDiccionarios } from "@/componentes/comunes";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const TAMANO = 25;
/** Filtros de la URL que pasan tal cual a la API. */
const FILTROS = ["codigo", "texto", "estadoId", "sinTipoId", "incompletas", "revision"] as const;

export function Piezas() {
  const { puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const filtros = Object.fromEntries(FILTROS.flatMap((f) => (params.get(f) ? [[f, params.get(f)!]] : [])));
  const { codigo = "", texto = "" } = filtros;
  const pagina = Number(params.get("pagina") ?? 1);
  const estado = params.get("estado") === "bajas" ? "bajas" : "activas";

  const { data, error, isFetching } = useQuery({
    queryKey: [CLAVES.piezas, { filtros, pagina, estado }],
    queryFn: () =>
      leer(
        api.consulta.piezas.$get({
          query: {
            ...filtros,
            pagina: String(pagina),
            tamano: String(TAMANO),
            estado,
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });

  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    const nuevos = new URLSearchParams();
    for (const clave of FILTROS) {
      const valor = String(datos.get(clave) ?? "").trim();
      if (valor) nuevos.set(clave, valor);
    }
    if (estado === "bajas") nuevos.set("estado", "bajas");
    setParams(nuevos);
  };
  const irA = (p: number) => {
    const nuevos = new URLSearchParams(params);
    nuevos.set("pagina", String(p));
    setParams(nuevos);
  };
  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / TAMANO)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-xl font-semibold">{estado === "bajas" ? "Piezas dadas de baja" : "Piezas"}</h1>
        <div className="flex gap-2">
          {puede("piezas:aprobar") && (
            <Button variant="outline" asChild>
              <Link to={estado === "bajas" ? "/piezas" : "/piezas?estado=bajas"}>
                {estado === "bajas" ? "Ver activas" : "Ver dadas de baja"}
              </Link>
            </Button>
          )}
          {puede("piezas:crear") && (
            <Button asChild>
              <Link to="/piezas/nueva">Nueva pieza</Link>
            </Button>
          )}
        </div>
      </div>

      <form onSubmit={buscar} className="flex flex-wrap gap-2" key={JSON.stringify(filtros)}>
        <Input name="codigo" defaultValue={codigo} placeholder="Código (I-00123, i 123…)" className="w-56" />
        <Input
          name="texto"
          defaultValue={texto}
          placeholder="Texto en la denominación o la descripción"
          className="min-w-64 flex-1"
        />
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
        <Filtros filtros={filtros} />
      </form>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Denominación</TableHead>
              <TableHead>Identificadores</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link to={`/piezas/${p.id}`} className="font-medium hover:underline">
                    {p.denominacion}
                  </Link>
                </TableCell>
                <TableCell className="space-x-1">
                  {p.identificadores.map((i) => (
                    <Badge key={`${i.tipo}-${i.valor}`} variant="secondary" title={i.tipo}>
                      {i.valor}
                    </Badge>
                  ))}
                </TableCell>
                <TableCell className="space-x-1">
                  {p.estado && <span>{p.estado}</span>}
                  {p.incompleta && <Badge variant="outline">Incompleta</Badge>}
                  {p.revision && <Badge variant="outline">{ETIQUETAS_REVISION[p.revision]}</Badge>}
                </TableCell>
              </TableRow>
            ))}
            {data?.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-muted-foreground">
                  No hay piezas que coincidan.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {data && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {data.total} piezas{isFetching && " · actualizando…"}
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

/** Los filtros de trabajo, como desplegables del mismo formulario de búsqueda. */
function Filtros({ filtros }: { filtros: Record<string, string> }) {
  const campos = useCampos();
  const diccionarios = useDiccionarios();
  const tipos = useQuery({
    queryKey: [CLAVES.tipos],
    queryFn: () => leer(api.configuracion["tipos-identificador"].$get()),
  });
  const diccionarioId = campos.data?.find((c) => c.clave === "estado")?.diccionarioId;
  const estados = diccionarios.data?.find((d) => d.id === diccionarioId)?.valores ?? [];
  const selector = (nombre: string, etiqueta: string, opciones: [string, string][]) => (
    <NativeSelect name={nombre} aria-label={etiqueta} defaultValue={filtros[nombre] ?? ""} className="w-48">
      <NativeSelectOption value="">{etiqueta}</NativeSelectOption>
      {opciones.map(([valor, texto]) => (
        <NativeSelectOption key={valor} value={valor}>
          {texto}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
  return (
    <div className="flex w-full flex-wrap gap-2">
      {selector(
        "estadoId",
        "Cualquier estado",
        estados.map((v) => [String(v.id), v.etiqueta]),
      )}
      {selector("sinTipoId", "Con o sin código", tipos.data?.map((t) => [String(t.id), `Sin ${t.nombre}`]) ?? [])}
      {selector("incompletas", "Completas e incompletas", [
        ["si", "Solo incompletas"],
        ["no", "Solo completas"],
      ])}
      {selector(
        "revision",
        "Con o sin curación",
        REVISIONES.map((r) => [r, `Curación: ${ETIQUETAS_REVISION[r].toLowerCase()}`]),
      )}
    </div>
  );
}
