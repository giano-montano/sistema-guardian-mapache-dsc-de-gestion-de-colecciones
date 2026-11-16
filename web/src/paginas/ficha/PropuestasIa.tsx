// Proponer datos con IA (RIA-01): pegar un texto sobre la pieza, revisar lo que la IA encontró y aplicar solo lo
// elegido. Aplicar usa la edición normal de la ficha, que valida y audita: la IA nunca guarda nada por su cuenta.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CLAVES, Casilla, ErrorDe, useAlGuardar, useCampos } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useIndexarPieza } from "@/lib/ia";
import type { DatosDeFicha } from "../FichaPieza";

export function PropuestasIa({ ficha }: { ficha: DatosDeFicha }) {
  const campos = useCampos();
  const [texto, setTexto] = useState("");
  const [elegidas, setElegidas] = useState(new Set<string>());
  const alGuardar = useAlGuardar(CLAVES.pieza, CLAVES.piezas);
  const param = { id: String(ficha.id) };

  const analizar = useMutation({
    mutationFn: () => leer(api.ia.piezas[":id"].extraccion.$post({ param, json: { texto } })),
    onSuccess: (r) => setElegidas(new Set(r.propuestas.filter((p) => p.aplicable).map((p) => p.clave))),
  });
  const indexar = useIndexarPieza();
  const aplicar = useMutation({
    mutationFn: () => {
      const propuestas = analizar.data?.propuestas.filter((p) => elegidas.has(p.clave) && p.aplicable) ?? [];
      // Un término propuesto se suma a los que ya tiene la pieza: no los reemplaza.
      const valores = Object.fromEntries(
        propuestas.map((p) => {
          const campo = campos.data?.find((c) => c.clave === p.clave);
          if (!campo || campo.tipo !== "termino" || !Array.isArray(p.valor)) return [p.clave, p.valor];
          const actuales = ficha.terminos.filter((t) => t.campoId === campo.id && t.terminoId).map((t) => t.terminoId!);
          return [p.clave, [...new Set([...actuales, ...p.valor])]];
        }),
      );
      return leer(api.piezas[":id"].$patch({ param, json: { valores } }));
    },
    onSuccess: async () => {
      indexar(ficha.id);
      analizar.reset();
      setTexto("");
      await alGuardar("Datos aplicados a la ficha");
    },
  });
  const propuestas = analizar.data?.propuestas ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Proponer datos con IA</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Pega un texto sobre la pieza (una ficha antigua, una nota de campo). La IA propone datos para la ficha; nada
          se guarda hasta que elijas qué aplicar. No pegues datos personales.
        </p>
        <Textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Texto a analizar" />
        <ErrorDe error={analizar.error ?? aplicar.error} />
        <Button onClick={() => analizar.mutate()} disabled={analizar.isPending || texto.trim().length < 10}>
          {analizar.isPending ? "Analizando…" : "Analizar"}
        </Button>
        {analizar.data && !propuestas.length && (
          <p className="text-muted-foreground">No encontré datos nuevos para la ficha en ese texto.</p>
        )}
        {propuestas.map((p) => (
          <div key={p.clave} className="space-y-1 rounded-md border p-2">
            <Casilla
              checked={elegidas.has(p.clave)}
              disabled={!p.aplicable}
              onChange={() =>
                setElegidas((actual) => {
                  const nuevo = new Set(actual);
                  if (!nuevo.delete(p.clave)) nuevo.add(p.clave);
                  return nuevo;
                })
              }
            >
              <span className="font-medium">{p.etiqueta}:</span> {p.mostrado}{" "}
              <Badge variant="outline">{Math.round(p.confianza * 100)} %</Badge>
            </Casilla>
            <p className="text-xs text-muted-foreground">
              Ahora: {p.actual ?? "—"} · Del texto: «{p.fuente}»
            </p>
            {p.nota && <p className="text-xs text-destructive">{p.nota}</p>}
          </div>
        ))}
        {propuestas.length > 0 && (
          <Button onClick={() => aplicar.mutate()} disabled={aplicar.isPending || !elegidas.size}>
            Aplicar las seleccionadas
          </Button>
        )}
        {analizar.data && <p className="text-xs text-muted-foreground">Motor: {analizar.data.motor}</p>}
      </CardContent>
    </Card>
  );
}
