// Las listas de lo que espera trabajo: piezas sin código principal (RF-06), fichas incompletas (RF-27), sin fotografías
// (RF-10) y registros en curación (RF-40). Son búsquedas con el filtro ya puesto, cada una con su explicación.
import { ETIQUETAS_REVISION, REVISIONES } from "@matp/esquemas";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { CLAVES, ErrorDe, useAlGuardar, useResumen } from "@/componentes/comunes";
import { type PiezaDeLista, Paginador, TablaPiezas } from "@/componentes/ListaPiezas";
import { Button } from "@/components/ui/button";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

const TAMANO = 25;
type Revision = (typeof REVISIONES)[number];

export type Lista = "codigo" | "incompletas" | "fotos" | "curacion";

/** El siguiente paso de un registro en curación. */
const SIGUIENTE: Partial<Record<Revision, Revision>> = { pendiente: "en_revision", en_revision: "validado" };

export function ListaTrabajo({ lista }: { lista: Lista }) {
  const { puede } = useSesion();
  const resumen = useResumen();
  const [params, setParams] = useSearchParams();
  const pagina = Number(params.get("pagina") ?? 1);
  const revision = (REVISIONES as readonly string[]).includes(params.get("revision") ?? "")
    ? (params.get("revision") as Revision)
    : "pendiente";
  const tipo = resumen.data?.tipoPrincipal;

  const filtro: Record<string, string> =
    lista === "codigo"
      ? { pendienteTipoId: String(tipo?.id ?? "") }
      : lista === "incompletas"
        ? { incompletas: "si" }
        : lista === "fotos"
          ? { sinFotos: "si" }
          : { revision };
  const textos = {
    codigo: {
      titulo: `Pendientes de ${tipo?.nombre ?? "código"}`,
      ayuda: `Piezas sin ${tipo?.nombre ?? "código principal"} cuyo régimen lo admite. Abre la ficha y agrégalo en Identificadores.`,
      vacio: "Ninguna pieza espera código.",
    },
    incompletas: {
      titulo: "Fichas incompletas",
      ayuda: "Les faltan campos que la configuración marca como obligatorios. La ficha dice cuáles.",
      vacio: "Todas las fichas tienen sus campos obligatorios.",
    },
    fotos: {
      titulo: "Piezas sin fotografías",
      ayuda: "Abre la ficha y suelta las fotos en su pestaña Fotografías.",
      vacio: "Todas las piezas tienen al menos una fotografía.",
    },
    curacion: {
      titulo: "Curación",
      ayuda: "Registros importados que esperan revisión. Validar exige que la ficha esté completa.",
      vacio: "No hay registros en este paso.",
    },
  }[lista];

  const listado = useQuery({
    queryKey: [CLAVES.piezas, "lista", filtro, pagina],
    queryFn: () =>
      leer(api.consulta.piezas.$get({ query: { ...filtro, pagina: String(pagina), tamano: String(TAMANO) } })),
    enabled: lista !== "codigo" || Boolean(tipo),
    placeholderData: keepPreviousData,
    // Las URL de las miniaturas vencen a los 5 minutos: se renuevan antes (A-03).
    refetchInterval: 4 * 60_000,
  });
  const alGuardar = useAlGuardar(CLAVES.piezas, CLAVES.pieza);
  const avanzar = useMutation({
    mutationFn: ({ id, nueva }: { id: number; nueva: Revision }) =>
      leer(api.piezas[":id"].revision.$post({ param: { id: String(id) }, json: { revision: nueva } })),
    onSuccess: (_, { nueva }) => alGuardar(`Pasó a «${ETIQUETAS_REVISION[nueva].toLowerCase()}»`),
    onError: (e) => toast.error(e.message),
  });
  const irA = (p: number) => {
    const nuevos = new URLSearchParams(params);
    nuevos.set("pagina", String(p));
    setParams(nuevos);
  };
  const accionCuracion = (p: PiezaDeLista) => {
    const nueva = p.revision && SIGUIENTE[p.revision];
    if (!nueva || !puede("piezas:aprobar")) return null;
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={avanzar.isPending}
        onClick={() => avanzar.mutate({ id: p.id, nueva })}
      >
        {nueva === "validado" ? "Validar" : "Empezar revisión"}
      </Button>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">{textos.titulo}</h1>
        <p className="text-sm text-muted-foreground">{textos.ayuda}</p>
      </div>
      {lista === "curacion" && (
        <nav aria-label="Pasos de la curación" className="flex flex-wrap gap-1 border-b pb-2">
          {REVISIONES.map((r) => (
            <Link
              key={r}
              to={`?revision=${r}`}
              aria-current={r === revision ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                r === revision ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {ETIQUETAS_REVISION[r]}
            </Link>
          ))}
        </nav>
      )}
      <ErrorDe error={listado.error} />
      {listado.data && (
        <>
          <TablaPiezas
            items={listado.data.items}
            vacio={textos.vacio}
            accion={lista === "curacion" ? accionCuracion : undefined}
          />
          <Paginador
            pagina={pagina}
            total={listado.data.total}
            tamano={TAMANO}
            actualizando={listado.isFetching}
            irA={irA}
          />
        </>
      )}
      {listado.isPending && !listado.isFetching && lista === "codigo" && resumen.data && !tipo && (
        <p className="text-sm text-muted-foreground">
          No hay ningún tipo de identificador único e inmutable: configúralo para usar esta lista.
        </p>
      )}
    </div>
  );
}
