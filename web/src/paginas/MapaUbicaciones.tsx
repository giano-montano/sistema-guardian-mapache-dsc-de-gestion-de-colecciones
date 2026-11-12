// El mapa de ubicaciones: el catálogo jerárquico (RF-24) dibujado como cajas dentro de cajas (la sede contiene sus
// ambientes; el ambiente, sus muebles), con cuántas piezas hay en cada una. No es un plano a escala: el museo no ha
// cargado uno, así que se dibuja la jerarquía que sí está registrada. Solo lee; las ubicaciones se editan en Configuración.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { Link } from "react-router";
import { CLAVES, ErrorDe, useUbicaciones } from "@/componentes/comunes";
import { Encabezado } from "@/componentes/Encabezado";
import { GaleriaPiezas } from "@/componentes/ListaPiezas";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

type Ubicacion = NonNullable<ReturnType<typeof useUbicaciones>["data"]>[number];
interface Nodo extends Ubicacion {
  hijos: Nodo[];
  /** Sus piezas y las de todo lo que contiene. */
  total: number;
}

function armar(ubicaciones: Ubicacion[]): Nodo[] {
  const hijosDe = (padreId: number | null): Nodo[] =>
    ubicaciones
      .filter((u) => u.padreId === padreId)
      .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"))
      .map((u) => {
        const hijos = hijosDe(u.id);
        return { ...u, hijos, total: u.piezas + hijos.reduce((n, h) => n + h.total, 0) };
      })
      // Una ubicación inactiva y vacía ya no dice nada: no se dibuja.
      .filter((n) => n.activo || n.total > 0);
  return hijosDe(null);
}

const piezas = (n: number) => `${n.toLocaleString("es-PE")} ${n === 1 ? "pieza" : "piezas"}`;

export function MapaUbicaciones() {
  const { puede } = useSesion();
  const ubicaciones = useUbicaciones();
  const [elegidaId, setElegidaId] = useState<number | null>(null);
  const arbol = armar(ubicaciones.data ?? []);
  const maximo = Math.max(1, ...arbol.map((n) => n.total));
  const elegida = ubicaciones.data?.find((u) => u.id === elegidaId) ?? null;

  return (
    <div className="space-y-4">
      <Encabezado
        titulo="Mapa de ubicaciones"
        descripcion="Dónde están las piezas: cada recuadro es un lugar del museo y contiene los lugares que hay dentro. Mientras más oscuro, más piezas guarda. Elige uno para ver sus piezas."
      />
      <ErrorDe error={ubicaciones.error} />
      {ubicaciones.data && !arbol.length && (
        <Card>
          <CardContent className="space-y-1 py-8 text-center text-sm text-muted-foreground">
            <p>Todavía no hay ubicaciones registradas.</p>
            {puede("configuracion:ver") && (
              <p>
                Se crean en{" "}
                <Link
                  to="/configuracion/ubicaciones"
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  Configuración → Ubicaciones
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
        <div className="space-y-3">
          {arbol.map((n) => (
            <Caja key={n.id} nodo={n} maximo={maximo} elegidaId={elegidaId} alElegir={setElegidaId} />
          ))}
          {arbol.length > 0 && (
            <p className="text-sm text-muted-foreground">
              ¿Buscas las que aún no tienen lugar?{" "}
              <Link to="/piezas?sinUbicacion=si" className="font-medium text-foreground underline underline-offset-2">
                Ver las piezas sin ubicación
              </Link>
            </p>
          )}
        </div>
        {arbol.length > 0 && (
          <aside aria-live="polite" className="lg:sticky lg:top-20">
            {elegida ? (
              <PiezasDe ubicacion={elegida} />
            ) : (
              <Card>
                <CardContent className="grid justify-items-center gap-2 py-10 text-center text-sm text-muted-foreground">
                  <MapPin className="size-6" />
                  <p className="max-w-[32ch] text-pretty">Elige un lugar del mapa para ver qué piezas hay ahí.</p>
                </CardContent>
              </Card>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function Caja({
  nodo,
  maximo,
  elegidaId,
  alElegir,
}: {
  nodo: Nodo;
  maximo: number;
  elegidaId: number | null;
  alElegir: (id: number) => void;
}) {
  const elegida = nodo.id === elegidaId;
  // De la tarjeta vacía a un pino suave: el texto sigue leyéndose en los dos temas.
  const tinte = Math.round((nodo.total / maximo) * 26);
  return (
    <div
      className={cn(
        "rounded-lg border transition-[border-color,box-shadow] duration-150 ease-salida",
        elegida && "border-primary ring-2 ring-ring/40",
      )}
      style={{ backgroundColor: `color-mix(in oklch, var(--primary) ${tinte}%, var(--card))` }}
    >
      <button
        type="button"
        aria-pressed={elegida}
        onClick={() => alElegir(nodo.id)}
        className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-foreground/5"
      >
        <span className="font-medium">{nodo.nombre}</span>
        <span className="text-xs text-muted-foreground">{nodo.nivel}</span>
        {!nodo.activo && <Badge variant="outline">Inactiva</Badge>}
        <span className="ml-auto tabular-nums">{piezas(nodo.total)}</span>
      </button>
      {nodo.hijos.length > 0 && (
        <div className="grid gap-2 px-2 pb-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
          {nodo.hijos.map((h) => (
            <Caja key={h.id} nodo={h} maximo={maximo} elegidaId={elegidaId} alElegir={alElegir} />
          ))}
        </div>
      )}
    </div>
  );
}

const MUESTRA = 12;

function PiezasDe({ ubicacion }: { ubicacion: Ubicacion }) {
  const lista = useQuery({
    queryKey: [CLAVES.piezas, "mapa-de-ubicaciones", ubicacion.id],
    queryFn: () =>
      leer(
        api.consulta.piezas.$get({
          query: { ubicacionId: String(ubicacion.id), pagina: "1", tamano: String(MUESTRA) },
        }),
      ),
    // Las URL de las miniaturas vencen a los 5 minutos: se renuevan antes (A-03).
    refetchInterval: 4 * 60_000,
  });
  return (
    <Card>
      <CardContent className="space-y-3">
        <div>
          <h2 className="font-heading text-base font-semibold text-balance">{ubicacion.ruta}</h2>
          <p className="text-sm text-muted-foreground">
            {lista.data ? `${piezas(lista.data.total)}, contando lo que hay dentro.` : "Cargando las piezas…"}
          </p>
        </div>
        <ErrorDe error={lista.error} />
        {lista.data && (
          <>
            <GaleriaPiezas compacta items={lista.data.items} vacio="No hay piezas en este lugar." />
            {lista.data.total > 0 && (
              <p className="text-sm">
                <Link to={`/piezas?ubicacionId=${ubicacion.id}`} className="font-medium underline underline-offset-2">
                  {lista.data.total > lista.data.items.length ? "Ver todas en Piezas" : "Abrir en Piezas"}
                </Link>
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
