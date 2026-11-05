// Gráficos de los reportes con Recharts: barras horizontales de una sola serie (cuántas piezas por grupo), en el color de
// acción del tema. Sin leyenda (una serie: el título la nombra), con el valor al final de cada barra y un tooltip con la
// etiqueta completa. La tabla del reporte sigue debajo: el gráfico no es la única forma de leer los datos.
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface Barra {
  etiqueta: string;
  valor: number;
}

const ALTO_BARRA = 30;
const numero = (v: number) => v.toLocaleString("es-PE");
const corto = (s: string, max = 28) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** La burbuja al pasar sobre una barra: la etiqueta completa y el valor. */
function Burbuja({ active, payload, sufijo }: { active?: boolean; payload?: { payload: Barra }[]; sufijo: string }) {
  const b = active ? payload?.[0]?.payload : undefined;
  if (!b) return null;
  return (
    <div className="max-w-xs rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-medium text-popover-foreground">{b.etiqueta}</p>
      <p className="text-muted-foreground tabular-nums">
        {numero(b.valor)}
        {sufijo}
      </p>
    </div>
  );
}

export function GraficoBarras({
  titulo,
  descripcion,
  barras,
  maximo,
  sufijo = "",
}: {
  titulo: string;
  descripcion?: ReactNode;
  barras: Barra[];
  /** El tope de la escala (100 para porcentajes); sin él, la barra más larga. */
  maximo?: number;
  sufijo?: string;
}) {
  if (!barras.length) return null;
  const quieto = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const resumen = barras.map((b) => `${b.etiqueta}: ${numero(b.valor)}${sufijo}`).join("; ");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{titulo}</CardTitle>
        {descripcion && <p className="text-sm text-muted-foreground">{descripcion}</p>}
      </CardHeader>
      <CardContent>
        <figure aria-label={`${titulo}. ${resumen}`} className="m-0">
          <ResponsiveContainer width="100%" height={barras.length * ALTO_BARRA + 24}>
            <BarChart data={barras} layout="vertical" margin={{ top: 0, right: 56, bottom: 0, left: 0 }}>
              <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                type="number"
                domain={[0, maximo ?? "auto"]}
                tickFormatter={(v: number) => `${numero(v)}${sufijo}`}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
              <YAxis
                type="category"
                dataKey="etiqueta"
                width={168}
                tickFormatter={(s: string) => corto(s)}
                tick={{ fill: "var(--foreground)", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "var(--muted)" }}
                content={<Burbuja sufijo={sufijo} />}
                isAnimationActive={false}
              />
              <Bar
                dataKey="valor"
                fill="var(--primary)"
                radius={[0, 4, 4, 0]}
                barSize={16}
                isAnimationActive={!quieto}
                animationDuration={400}
              >
                <LabelList
                  dataKey="valor"
                  position="right"
                  formatter={(v: unknown) => `${numero(Number(v))}${sufijo}`}
                  style={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </figure>
      </CardContent>
    </Card>
  );
}

/** Las cifras del alcance del reporte, en una fila de recuadros. */
export function Cifras({ cifras }: { cifras: { etiqueta: string; valor: number; atencion?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {cifras.map((c) => (
        <div key={c.etiqueta} className="flex flex-col gap-1.5 rounded-lg border bg-card p-4">
          <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {c.etiqueta}
            {c.atencion && c.valor > 0 && <span aria-hidden className="size-2 rounded-full bg-atencion" />}
          </dt>
          <dd className="font-heading text-2xl leading-none font-semibold tracking-tight tabular-nums">
            {numero(c.valor)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
