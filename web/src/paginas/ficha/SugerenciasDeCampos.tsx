// Sugerencias para los campos vacíos (EI-04): en la edición de la ficha, un botón que lee lo que la pieza ya tiene escrito
// y propone valores para los campos vacíos. Aceptar rellena el formulario; no guarda nada, la persona revisa y guarda
// con el botón de siempre (que valida y audita). Es un botón y no algo automático: cuida la cuota y no manda texto afuera
// sin que se pida. Sin IA, sin texto suficiente o sin campos vacíos, no se dibuja.
//
// Guía web aplicada: el resultado se anuncia en una región `status` (cortés); «Analizando…» no se anuncia; el botón usa
// `aria-disabled` y no `disabled` mientras trabaja, para que el teclado no pierda el foco.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import { type Campo, type DatosFicha, type ValorCampo } from "@/componentes/CamposFicha";
import { ErrorDe } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";
import type { DatosDeFicha } from "../FichaPieza";

/** Lo mismo que exige la API: con menos texto escrito no hay de dónde sacar nada. */
const MINIMO_TEXTO = 40;

const vacio = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

type Propuesta = Awaited<ReturnType<typeof pedir>>["propuestas"][number];
const pedir = (id: number) => leer(api.ia.piezas[":id"].sugerencias.$post({ param: { id: String(id) } }));

export function SugerenciasDeCampos({
  ficha,
  campos,
  form,
}: {
  ficha: DatosDeFicha;
  campos: Campo[];
  form: UseFormReturn<DatosFicha>;
}) {
  const { sesion, ve } = useSesion();
  const [usadas, setUsadas] = useState(new Set<string>());
  const sugerir = useMutation({ mutationFn: () => pedir(ficha.id), onMutate: () => setUsadas(new Set()) });

  // Los campos vacíos que la API puede llenar, y el texto ya guardado del que parte (la API lee la ficha guardada).
  const valores = form.watch("valores");
  const hayVacios = campos.some(
    (c) => c.activo && c.tipo !== "sistema" && c.tipo !== "texto_largo" && ve(c.clave) && vacio(valores[c.clave]),
  );
  const guardado = campos
    .filter((c) => c.activo && c.tipo === "texto_largo" && ve(c.clave))
    .map((c) => String(ficha.valores[c.clave] ?? "").trim())
    .join(" ");
  if (!sesion?.ia || !hayVacios || guardado.length < MINIMO_TEXTO) return null;

  /** Rellena el campo en el formulario, sin guardar. Un término se suma a los que ya hay. */
  const usar = (p: Propuesta) => {
    const campo = campos.find((c) => c.clave === p.clave);
    if (!campo || !p.aplicable) return;
    const ruta = `valores.${p.clave}` as const;
    const actuales = form.getValues(ruta);
    const nuevo =
      campo.tipo === "termino" && Array.isArray(p.valor)
        ? [
            ...(Array.isArray(actuales) ? actuales : []),
            ...p.valor.map((id) => ({ id, etiqueta: p.mostrado, ruta: [] })),
          ]
        : (p.valor as ValorCampo);
    form.setValue(ruta, nuevo as DatosFicha["valores"][string], { shouldDirty: true });
    setUsadas((antes) => new Set(antes).add(p.clave));
  };

  const pendientes = (sugerir.data?.propuestas ?? []).filter((p) => !usadas.has(p.clave));
  const aplicables = pendientes.filter((p) => p.aplicable);
  const mensaje = !sugerir.data
    ? ""
    : sugerir.data.propuestas.length === 0
      ? "No encontré nada nuevo en lo que ya está escrito."
      : `${sugerir.data.propuestas.length} sugerencias para campos vacíos.`;

  return (
    <div className="space-y-3 rounded-md border border-dashed p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          // `aria-disabled` y no `disabled`: el botón sigue en el orden del teclado mientras trabaja.
          aria-disabled={sugerir.isPending}
          onClick={() => !sugerir.isPending && sugerir.mutate()}
        >
          <Sparkles data-icon="inline-start" /> {sugerir.isPending ? "Buscando…" : "Sugerir campos vacíos"}
        </Button>
        <span className="text-muted-foreground">
          Lee lo que ya escribiste en la ficha. Nada se guarda hasta que guardes.
        </span>
      </div>
      <ErrorDe error={sugerir.error} />
      {/* Región de estado: anuncia el resultado una vez, no cada cambio. */}
      <p role="status" className="text-muted-foreground">
        {mensaje}
      </p>
      {pendientes.length > 0 && (
        <>
          <ul className="space-y-2">
            {pendientes.map((p) => (
              <li key={p.clave} className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded border bg-card p-2">
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-medium">{p.etiqueta}:</span> {p.mostrado}{" "}
                    <Badge variant="outline">{Math.round(p.confianza * 100)} %</Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">Del texto: «{p.fuente}»</p>
                  {p.nota && <p className="text-xs text-destructive">{p.nota}</p>}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!p.aplicable}
                  aria-label={`Usar la sugerencia para ${p.etiqueta}`}
                  onClick={() => usar(p)}
                >
                  Usar
                </Button>
              </li>
            ))}
          </ul>
          {aplicables.length > 1 && (
            <Button type="button" size="sm" variant="outline" onClick={() => aplicables.forEach(usar)}>
              Usar todas
            </Button>
          )}
        </>
      )}
    </div>
  );
}
