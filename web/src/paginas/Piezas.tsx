// Búsqueda de piezas por código o por texto, paginada (RF-41, RF-42), con los filtros de trabajo: estado (RF-22), sin
// código I (RF-06), incompletas (RF-27) y en curación (RF-40), y los filtros por atributos: colección, ubicación, régimen
// y cualquier campo de la ficha, combinables (RF-42, RF-43). Los filtros viven en la URL, así que una búsqueda se puede
// compartir o recargar.
// PROTOTIPO DE ARQUITECTURA: falta la exportación (RF-48).
import { type FormEvent, useState } from "react";
import { ETIQUETAS_REVISION, REVISIONES } from "@matp/esquemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import {
  CLAVES,
  useCampos,
  useColecciones,
  useDiccionarios,
  useRegimenes,
  useUbicaciones,
} from "@/componentes/comunes";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const TAMANO = 25;

/** Filtros de la URL que pasan tal cual a la API. */
const FILTROS = [
  "codigo",
  "texto",
  "estadoId",
  "sinTipoId",
  "incompletas",
  "revision",
  "coleccionId",
  "ubicacionId",
  "regimenId",
] as const;
/** Los filtros por campo van en la URL como `campo=clave:valor`; el formulario los nombra `campo:clave`. */
const CAMPO = "campo:";
/** La etiqueta del término elegido, solo para mostrarlo al recargar: no va a la API. */
const ROTULO = "rotulo:";
/** Los filtros de la URL que entiende la API, sin la página ni las etiquetas de los términos. */
const exportable = (params: URLSearchParams) =>
  new URLSearchParams([...params].filter(([k]) => k !== "pagina" && !k.startsWith(ROTULO))).toString();
/** Lo que se puede usar en un filtro por campo: los del sistema tienen su propio filtro. */
const FILTRABLES = new Set(["texto", "texto_largo", "medida", "numero", "fecha", "termino", "diccionario", "si_no"]);

export function Piezas() {
  const { puede, sesion } = useSesion();
  const [params, setParams] = useSearchParams();
  const filtros = Object.fromEntries(FILTROS.flatMap((f) => (params.get(f) ? [[f, params.get(f)!]] : [])));
  const { codigo = "", texto = "" } = filtros;
  const campos = params.getAll("campo");
  const pagina = Number(params.get("pagina") ?? 1);
  const estado = params.get("estado") === "bajas" ? "bajas" : "activas";

  const { data, error, isFetching } = useQuery({
    queryKey: [CLAVES.piezas, { filtros, campos, pagina, estado }],
    queryFn: () =>
      leer(
        api.consulta.piezas.$get({
          query: {
            ...filtros,
            ...(campos.length ? { campo: campos } : {}),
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
    for (const [nombre, v] of datos) {
      const valor = String(v).trim();
      const clave = nombre.slice(CAMPO.length);
      if (!nombre.startsWith(CAMPO) || !valor) continue;
      nuevos.append("campo", `${clave}:${valor}`);
      const rotulo = datos.get(ROTULO + clave);
      if (rotulo) nuevos.set(ROTULO + clave, String(rotulo));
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
          {sesion?.ia && (
            <Button variant="outline" asChild>
              <Link to="/piezas/significado">Buscar por significado</Link>
            </Button>
          )}
          {puede("consulta:exportar") && (
            // Todas las páginas, con los mismos filtros (RF-48). Los campos ocultos para el rol no salen (RF-57).
            <Button variant="outline" asChild>
              <a href={`/api/reportes/busqueda?${exportable(params)}`}>Exportar a Excel</a>
            </Button>
          )}
          {puede("piezas:crear") && (
            <Button asChild>
              <Link to="/piezas/nueva">Nueva pieza</Link>
            </Button>
          )}
        </div>
      </div>

      <form onSubmit={buscar} className="flex flex-wrap gap-2" key={params.toString()}>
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
        <MasFiltros filtros={filtros} campos={campos} params={params} />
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

/** Los filtros por atributos (RF-42, RF-43), plegados mientras no se usen. */
function MasFiltros({
  filtros,
  campos,
  params,
}: {
  filtros: Record<string, string>;
  campos: string[];
  params: URLSearchParams;
}) {
  const catalogo = useCampos();
  const colecciones = useColecciones();
  const ubicaciones = useUbicaciones();
  const regimenes = useRegimenes();
  const diccionarios = useDiccionarios();
  const porCampo = Object.fromEntries(campos.map((c) => [c.slice(0, c.indexOf(":")), c.slice(c.indexOf(":") + 1)]));
  const enUso = campos.length > 0 || Boolean(filtros.coleccionId || filtros.ubicacionId || filtros.regimenId);
  const filtrables = catalogo.data?.filter((c) => c.activo && FILTRABLES.has(c.tipo)) ?? [];

  // Los desplegables se remontan cuando llegan sus opciones: si no, el valor de la URL se pierde al recargar, porque
  // `defaultValue` solo se aplica en el primer render, cuando todavía no hay opciones.
  const selector = (nombre: string, etiqueta: string, opciones: { id: number; nombre: string }[]) => (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{etiqueta}</span>
      <NativeSelect key={opciones.length} name={nombre} defaultValue={filtros[nombre] ?? ""} className="w-full">
        <NativeSelectOption value="">Cualquiera</NativeSelectOption>
        {opciones.map((o) => (
          <NativeSelectOption key={o.id} value={o.id}>
            {o.nombre}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );

  const control = (c: (typeof filtrables)[number]) => {
    const nombre = CAMPO + c.clave;
    const valor = porCampo[c.clave] ?? "";
    switch (c.tipo) {
      case "termino":
        return (
          c.tesauroId && (
            <FiltroTermino
              clave={c.clave}
              tesauroId={c.tesauroId}
              etiqueta={c.etiqueta}
              inicial={
                valor ? { id: Number(valor), etiqueta: params.get(ROTULO + c.clave) ?? `#${valor}`, ruta: [] } : null
              }
            />
          )
        );
      case "diccionario":
      case "si_no": {
        const opciones =
          c.tipo === "si_no"
            ? [
                { id: "si", etiqueta: "Sí" },
                { id: "no", etiqueta: "No" },
              ]
            : (diccionarios.data?.find((d) => d.id === c.diccionarioId)?.valores ?? []);
        return (
          <NativeSelect
            key={opciones.length}
            name={nombre}
            aria-label={c.etiqueta}
            defaultValue={valor}
            className="w-full"
          >
            <NativeSelectOption value="">Cualquiera</NativeSelectOption>
            {opciones.map((o) => (
              <NativeSelectOption key={o.id} value={o.id}>
                {o.etiqueta}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        );
      }
      default:
        return (
          <Input
            name={nombre}
            aria-label={c.etiqueta}
            defaultValue={valor}
            type={c.tipo === "numero" ? "number" : c.tipo === "fecha" ? "date" : "text"}
            step={c.tipo === "numero" ? "any" : undefined}
            placeholder={c.tipo === "numero" || c.tipo === "fecha" ? undefined : "Contiene…"}
          />
        );
    }
  };

  return (
    <details open={enUso} className="w-full rounded-md border p-3">
      <summary className="cursor-pointer text-sm font-medium">Más filtros{enUso && " (en uso)"}</summary>
      <p className="mt-2 text-sm text-muted-foreground">
        Se combinan entre sí. La colección, la ubicación y los términos incluyen a sus dependientes.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {selector("coleccionId", "Colección", colecciones.data?.map((c) => ({ id: c.id, nombre: c.ruta })) ?? [])}
        {selector("ubicacionId", "Ubicación", ubicaciones.data?.map((u) => ({ id: u.id, nombre: u.ruta })) ?? [])}
        {selector("regimenId", "Régimen de tenencia", regimenes.data ?? [])}
        {filtrables.map((c) => (
          <div key={c.clave} className="space-y-1 text-sm">
            <span className="text-muted-foreground">{c.etiqueta}</span>
            {control(c)}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button type="submit" variant="secondary" size="sm">
          Aplicar filtros
        </Button>
        {enUso && (
          <Button variant="ghost" size="sm" asChild>
            <Link to={params.get("estado") === "bajas" ? "/piezas?estado=bajas" : "/piezas"}>Quitar filtros</Link>
          </Button>
        )}
      </div>
    </details>
  );
}

/** Un término del tesauro como filtro: el elegido viaja en el formulario en campos ocultos. */
function FiltroTermino({
  clave,
  tesauroId,
  etiqueta,
  inicial,
}: {
  clave: string;
  tesauroId: number;
  etiqueta: string;
  inicial: TerminoElegido | null;
}) {
  const [elegido, setElegido] = useState(inicial);
  return (
    <>
      <BuscadorTermino tesauroId={tesauroId} elegido={elegido} onElegir={setElegido} conInactivos etiqueta={etiqueta} />
      {elegido && (
        <>
          <input type="hidden" name={CAMPO + clave} value={elegido.id} />
          <input type="hidden" name={ROTULO + clave} value={elegido.etiqueta} />
        </>
      )}
    </>
  );
}
