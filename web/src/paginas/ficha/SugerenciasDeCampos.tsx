// Completar la ficha desde lo escrito (EI-06), al registrar y al editar: un botón que lee el texto largo tal como está en
// el formulario (guardado o no) y propone valores para los campos que están vacíos en el formulario, además de hacer
// hasta 3 preguntas pertinentes. Quien transcribe valida siempre: usar una sugerencia solo rellena el formulario y queda
// en «por revisar» hasta guardar; nada se guarda solo. Es un botón y no algo automático: cuida la cuota y no manda texto
// afuera sin que se pida. Sin IA, sin texto suficiente o sin campos vacíos, no se dibuja.
//
// Guía web aplicada: controles relacionados en `fieldset` con `legend`; la ayuda enlazada con `aria-describedby`; el
// resultado se anuncia en una región `status` cortés (una vez); «Buscando…» no se anuncia; el botón usa `aria-disabled`
// y no `disabled` mientras trabaja, para que el teclado no pierda el foco.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MAXIMO_TEXTO_SUGERENCIAS, MINIMO_TEXTO_SUGERENCIAS } from "@matp/esquemas";
import { Sparkles } from "lucide-react";
import { type UseFormReturn, useWatch } from "react-hook-form";
import { type Campo, type DatosFicha, type ValorCampo } from "@/componentes/CamposFicha";
import { ErrorDe } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const vacio = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

const pedir = (texto: string, vacios: string[]) => leer(api.ia.ficha.sugerencias.$post({ json: { texto, vacios } }));
type Propuesta = Awaited<ReturnType<typeof pedir>>["propuestas"][number];

export function SugerenciasDeCampos({ campos, form }: { campos: Campo[]; form: UseFormReturn<DatosFicha> }) {
  const { sesion, ve } = useSesion();
  // Lo que se usó y la persona aún debe revisar, por campo. Se conserva hasta guardar la ficha.
  const [porRevisar, setPorRevisar] = useState(new Map<string, Propuesta>());
  const sugerir = useMutation({ mutationFn: (p: { texto: string; vacios: string[] }) => pedir(p.texto, p.vacios) });

  // `useWatch` y no `form.watch`: este componente se suscribe solo y se actualiza al escribir en el formulario.
  const valores = useWatch({ control: form.control, name: "valores" });
  // Los campos vacíos EN EL FORMULARIO que la API puede llenar, y el texto largo del formulario del que parte.
  const vacios = campos
    .filter(
      (c) => c.activo && c.tipo !== "sistema" && c.tipo !== "texto_largo" && ve(c.clave) && vacio(valores[c.clave]),
    )
    .map((c) => c.clave);
  // Se arma como lo hace la API (una línea «Etiqueta: valor» por campo con texto), para que los dos cuenten igual.
  const texto = campos
    .filter((c) => c.activo && c.tipo === "texto_largo" && ve(c.clave))
    .map((c) => ({ etiqueta: c.etiqueta, valor: String(valores[c.clave] ?? "").trim() }))
    .filter((c) => c.valor)
    .map((c) => `${c.etiqueta}: ${c.valor}`)
    .join("\n")
    .slice(0, MAXIMO_TEXTO_SUGERENCIAS);
  if (!sesion?.ia || !vacios.length || texto.length < MINIMO_TEXTO_SUGERENCIAS) return null;

  /** Rellena el campo en el formulario, sin guardar. Un término se suma a los que ya hay. */
  const usar = (p: Propuesta) => {
    const campo = campos.find((c) => c.clave === p.clave);
    if (!campo || !p.aplicable) return;
    const ruta = `valores.${p.clave}` as const;
    const actuales = form.getValues(ruta);
    // Si la persona llenó el campo a mano después de pedir las sugerencias, no se pisa (solo campos vacíos).
    if (campo.tipo !== "termino" && !vacio(actuales)) return;
    const yaEstan = new Set(Array.isArray(actuales) ? actuales.map((t) => (typeof t === "number" ? t : t.id)) : []);
    const nuevo =
      campo.tipo === "termino" && Array.isArray(p.valor)
        ? [
            ...(Array.isArray(actuales) ? actuales : []),
            // La API propone un término por campo: `mostrado` es su etiqueta.
            ...p.valor.filter((id) => !yaEstan.has(id)).map((id) => ({ id, etiqueta: p.mostrado, ruta: [] })),
          ]
        : (p.valor as ValorCampo);
    form.setValue(ruta, nuevo as DatosFicha["valores"][string], { shouldDirty: true });
    setPorRevisar((antes) => new Map(antes).set(p.clave, p));
  };

  // El resultado vale solo mientras el texto sea el que se consultó: si la persona lo cambió, ya no tiene sustento.
  const resultado = sugerir.variables?.texto === texto ? sugerir.data : undefined;
  const propuestas = (resultado?.propuestas ?? []).filter((p) => vacio(valores[p.clave]));
  const aplicables = propuestas.filter((p) => p.aplicable);
  // Una pregunta deja de valer cuando la persona ya llenó ese campo.
  const preguntas = (resultado?.preguntas ?? []).filter((q) => vacio(valores[q.clave]));
  // Lo usado que sigue en el formulario: si la persona borró el campo, ya no hay nada que revisar.
  const porRevisarAhora = [...porRevisar.values()].filter((p) => !vacio(valores[p.clave]));
  const total = resultado ? resultado.propuestas.length : 0;
  const mensaje = !resultado
    ? ""
    : total === 0 && resultado.preguntas.length === 0
      ? "No encontré nada nuevo en lo que escribiste."
      : `${total} ${total === 1 ? "sugerencia" : "sugerencias"} y ${resultado.preguntas.length} ${resultado.preguntas.length === 1 ? "pregunta" : "preguntas"}.`;

  return (
    <fieldset className="space-y-3 rounded-md border border-dashed p-3 text-sm">
      <legend className="px-1 font-medium">Completar con IA</legend>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          aria-describedby="ayuda-completar"
          // `aria-disabled` y no `disabled`: el botón sigue en el orden del teclado mientras trabaja.
          aria-disabled={sugerir.isPending}
          onClick={() => !sugerir.isPending && sugerir.mutate({ texto, vacios })}
        >
          <Sparkles data-icon="inline-start" /> {sugerir.isPending ? "Buscando…" : "Completar campos vacíos"}
        </Button>
        <span id="ayuda-completar" className="text-muted-foreground">
          Lee lo que escribiste en la descripción, aunque no esté guardado. Tú revisas cada dato; nada se guarda hasta
          que pulses «Guardar».
        </span>
      </div>
      <ErrorDe error={sugerir.error} />
      {/* Región de estado: anuncia el resultado una vez, no cada cambio. */}
      <p role="status" className="text-muted-foreground">
        {mensaje}
      </p>

      {propuestas.length > 0 && (
        <>
          <ul className="space-y-2">
            {propuestas.map((p) => (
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

      {preguntas.length > 0 && (
        <section aria-labelledby="preguntas-titulo" className="space-y-1">
          <h3 id="preguntas-titulo" className="font-medium">
            Para completar la ficha, el texto no aclara:
          </h3>
          <ul className="list-disc space-y-1 pl-5">
            {preguntas.map((q) => (
              <li key={q.clave}>
                <span className="font-medium">{q.etiqueta}:</span> {q.pregunta}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Respóndelas escribiendo en el campo; no se guardan aparte.</p>
        </section>
      )}

      {porRevisarAhora.length > 0 && (
        <section aria-labelledby="revisar-titulo" className="space-y-1">
          <h3 id="revisar-titulo" className="font-medium">
            Sugeridas por la IA, por revisar
          </h3>
          <ul className="space-y-1">
            {porRevisarAhora.map((p) => (
              <li key={p.clave} className="text-muted-foreground">
                <span className="font-medium text-foreground">{p.etiqueta}:</span> {p.mostrado} · «{p.fuente}»
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Comprueba que sea correcto antes de guardar.</p>
        </section>
      )}
    </fieldset>
  );
}
