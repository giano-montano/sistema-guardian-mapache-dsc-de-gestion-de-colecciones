// Edición de la ficha (RF-01, RF-08, RF-09, RF-12, RF-25): una pantalla aparte de la ficha, con guardar siempre a la vista y
// aviso si se sale sin guardar (RNF-02). Identificadores, estado, fotos y documentos se gestionan en la ficha.
import { useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { type Campo, CamposFicha, type DatosFicha, type ValorCampo, valoresParaApi } from "@/componentes/CamposFicha";
import { CLAVES, ErrorDe, marcarErrores, useAlGuardar, useCampos } from "@/componentes/comunes";
import { SalirSinGuardar } from "@/componentes/SalirSinGuardar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, leer } from "@/lib/api";
import { useIndexarPieza } from "@/lib/ia";
import { useSesion } from "@/lib/sesion";
import type { DatosDeFicha } from "./FichaPieza";
import { SugerenciasDeCampos } from "./ficha/SugerenciasDeCampos";

export function EditarPieza() {
  const id = useParams().id!;
  const { puede } = useSesion();
  const campos = useCampos();
  const ficha = useQuery({
    queryKey: [CLAVES.pieza, id],
    queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id } })),
  });
  if (ficha.isPending || campos.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (ficha.error || campos.error) return <ErrorDe error={ficha.error ?? campos.error} />;
  if (!puede("piezas:editar") || ficha.data.bajaEn) return <Navigate to={`/piezas/${id}`} replace />;
  return <Formulario ficha={ficha.data} campos={campos.data} />;
}

/** Los términos asignados de cada campo de tesauro, por clave, como los espera el formulario. */
function terminosPorClave(ficha: DatosDeFicha, campos: Campo[]) {
  const porClave: Record<string, { id: number; etiqueta: string; ruta: string[] }[]> = {};
  for (const c of campos.filter((c) => c.tipo === "termino"))
    porClave[c.clave] = ficha.terminos
      .filter((t) => t.campoId === c.id && t.terminoId !== null)
      .map((t) => ({ id: t.terminoId!, etiqueta: t.etiqueta ?? t.valorOriginal, ruta: [] }));
  return porClave;
}

/** Los valores históricos de un campo de tesauro que aún no tienen término (RF-21): se muestran tal cual. */
const historicos = (ficha: DatosDeFicha, campo: Campo) =>
  ficha.terminos.filter((t) => t.campoId === campo.id && t.terminoId === null).map((t) => t.valorOriginal);

function Formulario({ ficha, campos }: { ficha: DatosDeFicha; campos: Campo[] }) {
  const navegar = useNavigate();
  const alGuardar = useAlGuardar(CLAVES.pieza, CLAVES.piezas);
  const form = useForm<DatosFicha>({
    values: {
      denominacion: ficha.denominacion,
      identificadores: [],
      estadoId: null,
      coleccionId: ficha.coleccion?.id ?? null,
      regimenId: ficha.regimen?.id ?? null,
      condicionesUso: ficha.condicionesUso ?? "",
      ubicacionId: ficha.ubicacion?.id ?? null,
      valores: { ...(ficha.valores as Record<string, ValorCampo>), ...terminosPorClave(ficha, campos) },
    },
    // Si la ficha se recarga, lo que el usuario está editando sin guardar se conserva.
    resetOptions: { keepDirtyValues: true },
  });
  const guardada = useRef(false);
  const { isDirty } = form.formState;
  const indexar = useIndexarPieza();
  const guardar = useMutation({
    mutationFn: (d: DatosFicha) =>
      leer(
        api.piezas[":id"].$patch({
          param: { id: String(ficha.id) },
          json: {
            denominacion: d.denominacion,
            coleccionId: d.coleccionId,
            regimenId: d.regimenId,
            condicionesUso: d.condicionesUso,
            ...(d.ubicacionId !== null && { ubicacionId: d.ubicacionId }),
            valores: valoresParaApi(d.valores),
          },
        }),
      ),
    onSuccess: async () => {
      indexar(ficha.id);
      guardada.current = true;
      await alGuardar();
      void navegar(`/piezas/${ficha.id}`);
    },
    onError: (e) => marcarErrores(e, form.setError),
  });
  const conHistoricos = campos.filter((c) => c.tipo === "termino" && historicos(ficha, c).length);

  return (
    <form
      onSubmit={(e) => void form.handleSubmit((d) => guardar.mutate(d))(e)}
      noValidate
      className="mx-auto max-w-3xl"
    >
      <SalirSinGuardar hayCambios={isDirty} guardado={guardada} />
      <div className="mb-4">
        <p className="text-sm text-muted-foreground">
          <Link to={`/piezas/${ficha.id}`} className="hover:underline">
            ← {ficha.denominacion}
          </Link>
        </p>
        <h1 className="font-heading text-2xl font-semibold">Editar la ficha</h1>
      </div>
      <Card>
        <CardContent className="space-y-4">
          <ErrorDe error={guardar.error} />
          <SugerenciasDeCampos ficha={ficha} campos={campos} form={form} />
          <CamposFicha form={form} campos={campos} />
          {conHistoricos.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Valores históricos sin normalizar:{" "}
              {conHistoricos.map((c) => `${c.etiqueta}: ${historicos(ficha, c).join(", ")}`).join(" · ")}. Se asignan a
              un término en Vocabularios › Normalización.
            </p>
          )}
        </CardContent>
      </Card>
      <div className="sticky bottom-0 z-10 -mx-1 mt-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-1 py-3 backdrop-blur">
        <Button type="submit" disabled={guardar.isPending || !isDirty}>
          {guardar.isPending ? "Guardando…" : "Guardar cambios"}
        </Button>
        <Button variant="ghost" asChild>
          <Link to={`/piezas/${ficha.id}`}>Cancelar</Link>
        </Button>
        {isDirty && <span className="text-sm text-muted-foreground">Hay cambios sin guardar</span>}
      </div>
    </form>
  );
}
