// Búsqueda de piezas por código o por texto, paginada (RF-41, RF-42), con los filtros de trabajo: estado (RF-22), sin
// código I (RF-06), incompletas (RF-27) y en curación (RF-40), y los filtros por atributos: colección, ubicación, régimen
// y cualquier campo de la ficha, combinables (RF-42, RF-43). Los filtros viven en la URL, así que una búsqueda se puede
// compartir o recargar.
// Una sola caja busca por código o por texto. Se ve en tabla o en galería, con la imagen principal.
import { type FormEvent, useState } from "react";
import { ETIQUETAS_REVISION, REVISIONES } from "@matp/esquemas";
import { LayoutGrid, List } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import { Encabezado } from "@/componentes/Encabezado";
import { Badge } from "@/components/ui/badge";
import type { PasoRecorrido } from "@/lib/recorrido";
import { GaleriaPiezas, Paginador, TablaPiezas } from "@/componentes/ListaPiezas";
import { RelacionadasPorSignificado } from "@/componentes/RelacionadasPorSignificado";
import {
  CLAVES,
  useCampos,
  useColecciones,
  useDiccionarios,
  useRegimenes,
  useUbicaciones,
} from "@/componentes/comunes";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const TAMANO = 25;

/** Filtros de la URL que pasan tal cual a la API. */
const FILTROS = [
  "q",
  "sinEstado",
  "sinUbicacion",
  "ubicacionExacta",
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
  new URLSearchParams([...params].filter(([k]) => k !== "pagina" && k !== "vista" && !k.startsWith(ROTULO))).toString();
const CLAVE_VISTA = "matp:vista-piezas";
/** La forma de ver las piezas que se eligió la última vez en este navegador. Sin elección: galería. */
function vistaGuardada() {
  try {
    return localStorage.getItem(CLAVE_VISTA) === "tabla" ? "tabla" : "galeria";
  } catch {
    return "galeria";
  }
}

const RECORRIDO: PasoRecorrido[] = [
  {
    en: "[data-recorrido=buscar-piezas]",
    titulo: "Busca como te salga",
    texto: "Escribe un código en cualquier formato (I-123, i 00123) o una parte del nombre de la pieza.",
  },
  {
    en: "[data-recorrido=filtros-piezas]",
    titulo: "Acota con filtros",
    texto: "Combina estado, colección, ubicación o cualquier dato de la ficha. Los filtros se suman entre sí.",
  },
  {
    en: "[data-recorrido=vista-piezas]",
    titulo: "Galería o tabla",
    texto:
      "La galería muestra las fotos en grande; la tabla, más piezas por pantalla. El sistema recuerda tu elección.",
  },
  {
    en: "[data-recorrido=lista-piezas]",
    titulo: "Abre una pieza",
    texto: "Haz clic en cualquier pieza para ver su ficha completa, sus fotos y su historial.",
    lado: "top",
  },
];

/** Lo que se puede usar en un filtro por campo: los del sistema tienen su propio filtro. */
const FILTRABLES = new Set(["texto", "texto_largo", "medida", "numero", "fecha", "termino", "diccionario", "si_no"]);

export function Piezas() {
  const { puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const filtros = Object.fromEntries(FILTROS.flatMap((f) => (params.get(f) ? [[f, params.get(f)!]] : [])));
  const q = params.get("q") ?? params.get("codigo") ?? params.get("texto") ?? "";
  // La galería es la vista de entrada; quien prefiere la tabla la elige una vez y se recuerda.
  const galeria = (params.get("vista") ?? vistaGuardada()) !== "tabla";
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
    // Las URL de las miniaturas vencen a los 5 minutos: se renuevan antes (A-03).
    refetchInterval: 4 * 60_000,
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
    if (!galeria) nuevos.set("vista", "tabla");
    setParams(nuevos);
  };
  const cambiarVista = (vista: "tabla" | "galeria") => {
    const nuevos = new URLSearchParams(params);
    nuevos.set("vista", vista);
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      // Sin almacenamiento (ventana privada): la elección dura mientras siga en la URL.
    }
    setParams(nuevos, { replace: true });
  };
  // Filtros que vienen de un reporte y no tienen control en el formulario: se dicen para que no pasen inadvertidos.
  const delReporte = [
    params.get("sinEstado") && "sin estado",
    params.get("sinUbicacion") && "sin ubicación",
    params.get("ubicacionExacta") && "solo en esa ubicación, sin las que contiene",
  ].filter((t): t is string => Boolean(t));
  const hayFiltros = [...params.keys()].some((k) => k !== "pagina" && k !== "vista" && k !== "estado");
  const vacio = hayFiltros ? (
    <>
      No hay piezas que coincidan.{" "}
      <Link to="/piezas" className="underline">
        Quitar la búsqueda y los filtros
      </Link>
    </>
  ) : (
    "Aún no hay piezas."
  );
  const irA = (p: number) => {
    const nuevos = new URLSearchParams(params);
    nuevos.set("pagina", String(p));
    setParams(nuevos);
  };

  return (
    <div className="space-y-4">
      <Encabezado
        titulo={estado === "bajas" ? "Piezas dadas de baja" : "Piezas"}
        descripcion={
          estado === "bajas"
            ? "Piezas retiradas del catálogo. No se borran: conservan su ficha y su historial, y se pueden restaurar."
            : "Todas las piezas del catálogo. Busca por código o por nombre, o combina filtros para encontrar lo que necesitas."
        }
        recorrido={RECORRIDO}
        acciones={
          <>
            <div
              role="group"
              aria-label="Forma de ver las piezas"
              className="flex rounded-lg border bg-card p-0.5"
              data-recorrido="vista-piezas"
            >
              <Button
                variant={galeria ? "ghost" : "secondary"}
                size="icon-sm"
                aria-label="Ver en tabla"
                aria-pressed={!galeria}
                onClick={() => cambiarVista("tabla")}
              >
                <List />
              </Button>
              <Button
                variant={galeria ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Ver en galería"
                aria-pressed={galeria}
                onClick={() => cambiarVista("galeria")}
              >
                <LayoutGrid />
              </Button>
            </div>
            {puede("piezas:aprobar") && (
              <Button variant="outline" asChild>
                <Link to={estado === "bajas" ? "/piezas" : "/piezas?estado=bajas"}>
                  {estado === "bajas" ? "Ver activas" : "Ver dadas de baja"}
                </Link>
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
          </>
        }
      />

      <form onSubmit={buscar} className="flex flex-wrap gap-2" key={exportable(params)} data-recorrido="filtros-piezas">
        <Input
          name="q"
          type="search"
          defaultValue={q}
          aria-label="Buscar por código o por texto"
          data-recorrido="buscar-piezas"
          placeholder="Código (I-00123, i 123…) o parte de la denominación o la descripción"
          className="min-w-64 flex-1 bg-card"
        />
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
        <Filtros filtros={filtros} />
        <MasFiltros filtros={filtros} campos={campos} params={params} />
      </form>

      {delReporte.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Viendo solo:</span>
          {delReporte.map((t) => (
            <Badge key={t} variant="secondary">
              {t}
            </Badge>
          ))}
          <Link to="/piezas" className="underline underline-offset-2">
            Ver todas
          </Link>
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      <div data-recorrido="lista-piezas" className="space-y-4">
        {data &&
          (galeria ? (
            <GaleriaPiezas items={data.items} vacio={vacio} />
          ) : (
            <TablaPiezas items={data.items} vacio={vacio} />
          ))}
        {data && <Paginador pagina={pagina} total={data.total} tamano={TAMANO} actualizando={isFetching} irA={irA} />}
        {data && estado === "activas" && data.total <= data.items.length && (
          // EI-01: la IA completa la búsqueda desde la misma caja; si no hay IA o resultados, no se ve nada. Solo cuando
          // todos los resultados exactos caben en la página, para poder quitarlos de las sugerencias sin errores.
          <RelacionadasPorSignificado
            q={filtros.q ?? filtros.texto ?? ""}
            filtros={filtros}
            campos={campos}
            excluir={data.items.map((p) => p.id)}
          />
        )}
      </div>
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
    <NativeSelect name={nombre} aria-label={etiqueta} defaultValue={filtros[nombre] ?? ""} className="w-full sm:w-56">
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
