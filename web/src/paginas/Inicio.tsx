// Inicio: qué hay en el catálogo, qué espera trabajo y las tareas frecuentes, a un clic (RNF-02). Cada bloque aparece
// solo si el rol puede verlo o usarlo (RF-52, RF-57).
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, FileChartColumn, FileUp, ImageOff, ListX, Plus, ScanSearch, Search } from "lucide-react";
import { Link } from "react-router";
import { Operacion } from "@/componentes/Auditoria";
import { ErrorDe, fecha, useResumen } from "@/componentes/comunes";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

function saludo() {
  const hora = new Date().getHours();
  return hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
}

/** Lo que espera trabajo: la cifra manda; el punto ocre dice que hay algo por atender. Se eleva 2 px al pasar. */
function Tarea({ a, icono, cifra, texto }: { a: string; icono: ReactNode; cifra: number; texto: string }) {
  return (
    <Link
      to={a}
      className="group flex flex-col gap-2 rounded-lg border bg-card p-4 transition-[transform,box-shadow,border-color] duration-200 ease-salida hover:-translate-y-0.5 hover:border-input hover:shadow-[0_6px_16px_-6px_rgb(0_0_0/0.14)] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-start gap-1.5 text-sm text-muted-foreground [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
        {icono}
        <span className="min-w-0 flex-1 line-clamp-2">{texto}</span>
        {cifra > 0 && <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-atencion" />}
      </span>
      <span className="font-heading text-3xl leading-none font-semibold tracking-tight tabular-nums">
        {cifra.toLocaleString("es-PE")}
      </span>
    </Link>
  );
}

export function Inicio() {
  const { sesion, puede } = useSesion();
  const conCatalogo = puede("consulta:ver");
  const resumen = useResumen();
  const actividad = useQuery({
    queryKey: ["auditoria", "reciente"],
    queryFn: () => leer(api.auditoria.$get({ query: { pagina: "1", tamano: "6" } })),
    enabled: puede("seguridad:ver"),
  });
  const r = resumen.data;
  const primerNombre = sesion?.usuario.nombre.split(" ")[0];
  const mayorEstado = Math.max(1, ...(r?.porEstado.map((e) => e.piezas) ?? []));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">
            {saludo()}, {primerNombre}
          </h1>
          <p className="text-sm text-muted-foreground">
            {r ? `${r.activas.toLocaleString("es-PE")} piezas activas en el catálogo.` : "Resumen del catálogo."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {conCatalogo && (
            <Button variant="outline" asChild>
              <Link to="/piezas">
                <Search data-icon="inline-start" /> Buscar
              </Link>
            </Button>
          )}
          {puede("importacion:crear") && (
            <Button variant="outline" asChild>
              <Link to="/importacion">
                <FileUp data-icon="inline-start" /> Importar Excel
              </Link>
            </Button>
          )}
          {conCatalogo && (
            <Button variant="outline" asChild>
              <Link to="/reportes">
                <FileChartColumn data-icon="inline-start" /> Reportes
              </Link>
            </Button>
          )}
          {puede("piezas:crear") && (
            <Button asChild>
              <Link to="/piezas/nueva">
                <Plus data-icon="inline-start" /> Nueva pieza
              </Link>
            </Button>
          )}
        </div>
      </div>

      <ErrorDe error={resumen.error} />
      {r && (
        <section aria-label="Lo que espera trabajo" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {r.pendientesDeCodigo !== null && (
            <Tarea
              a="/piezas/pendientes-de-codigo"
              icono={<ScanSearch />}
              cifra={r.pendientesDeCodigo}
              texto={`Pendientes de ${r.tipoPrincipal?.nombre ?? "código"}`}
            />
          )}
          <Tarea a="/piezas/incompletas" icono={<ListX />} cifra={r.incompletas} texto="Fichas incompletas" />
          {r.sinFotos !== null && (
            <Tarea a="/piezas/sin-fotos" icono={<ImageOff />} cifra={r.sinFotos} texto="Sin fotografías" />
          )}
          {puede("piezas:aprobar") && (
            <Tarea a="/piezas/curacion" icono={<ClipboardCheck />} cifra={r.enCuracion} texto="En curación" />
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {r && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Completitud del catálogo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="font-heading text-3xl font-semibold tabular-nums">{r.completitud}%</p>
              <div
                role="progressbar"
                aria-label="Fichas con todos sus campos obligatorios"
                aria-valuenow={r.completitud}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div className="h-full bg-primary" style={{ width: `${r.completitud}%` }} />
              </div>
              <p className="text-sm text-muted-foreground">Fichas con todos sus campos obligatorios.</p>
            </CardContent>
          </Card>
        )}
        {r && r.porEstado.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Piezas por estado</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {r.porEstado.map((e) => (
                  <li key={e.estado ?? "sin-estado"} className="grid grid-cols-[8.5rem_1fr_3rem] items-center gap-2">
                    <span className="truncate">{e.estado ?? "Sin estado"}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-secondary">
                      <span
                        className="block h-full bg-primary"
                        style={{ width: `${(e.piezas / mayorEstado) * 100}%` }}
                      />
                    </span>
                    <span className="text-right tabular-nums">{e.piezas.toLocaleString("es-PE")}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
        {actividad.data && (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Actividad reciente</CardTitle>
            </CardHeader>
            <CardContent>
              {!actividad.data.items.length && <p className="text-sm text-muted-foreground">Aún no hay actividad.</p>}
              <ul className="divide-y">
                {actividad.data.items.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Operacion registro={a} />
                    <span className="text-xs text-muted-foreground">
                      {a.entidad} {a.registroId} · {fecha(a.fecha)}
                    </span>
                  </li>
                ))}
              </ul>
              <Button variant="link" className="h-auto p-0" asChild>
                <Link to="/seguridad/auditoria">Ver toda la auditoría</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
