// Registro de una pieza (RF-01 a RF-03, RF-06, RF-08, RF-09, RF-22, RF-25): la ficha se arma con el catálogo de campos
// vigente. La API valida cada campo contra ese catálogo (RF-12) y sus mensajes se marcan en el campo que corresponde.
// Una pieza puede registrarse sin código I: queda pendiente de asignación.
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { CamposFicha, type DatosFicha, valoresParaApi } from "@/componentes/CamposFicha";
import { CLAVES, ErrorDe, marcarErrores, useCampos, useDiccionarios } from "@/componentes/comunes";
import { SalirSinGuardar } from "@/componentes/SalirSinGuardar";
import { AvisoDuplicado } from "./ficha/AvisoDuplicado";
import { SugerenciasDeCampos } from "./ficha/SugerenciasDeCampos";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, leer } from "@/lib/api";
import { useIndexarPieza } from "@/lib/ia";

export function NuevaPieza() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const campos = useCampos();
  const diccionarios = useDiccionarios();
  const tipos = useQuery({
    queryKey: [CLAVES.tipos],
    queryFn: () => leer(api.configuracion["tipos-identificador"].$get()),
  });
  const form = useForm<DatosFicha>({
    defaultValues: {
      denominacion: "",
      coleccionId: null,
      regimenId: null,
      condicionesUso: "",
      ubicacionId: null,
      valores: {},
      identificadores: [],
      estadoId: null,
    },
  });
  const identificadores = useFieldArray({ control: form.control, name: "identificadores" });
  const indexar = useIndexarPieza();
  const crear = useMutation({
    mutationFn: (d: DatosFicha) =>
      leer(
        api.piezas.$post({
          json: {
            denominacion: d.denominacion,
            identificadores: d.identificadores,
            coleccionId: d.coleccionId,
            // Sin régimen elegido, la API usa el de la colección (RF-09).
            ...(d.regimenId !== null && { regimenId: d.regimenId }),
            condicionesUso: d.condicionesUso,
            // Un select registrado sin elegir puede llegar como 0: es «sin estado».
            estadoId: d.estadoId || null,
            ubicacionId: d.ubicacionId,
            valores: valoresParaApi(d.valores),
          },
        }),
      ),
    onSuccess: async ({ id }) => {
      indexar(id);
      await cliente.invalidateQueries({ queryKey: [CLAVES.piezas] });
      creada.current = true;
      toast.success("Pieza registrada. Ahora puedes agregar sus fotografías");
      void navegar(`/piezas/${id}?seccion=fotos`);
    },
    onError: (e) => marcarErrores(e, form.setError),
  });
  const { errors: errores, isDirty } = form.formState;
  const creada = useRef(false);
  const estadoCampo = campos.data?.find((c) => c.clave === "estado");
  const estados = diccionarios.data?.find((d) => d.id === estadoCampo?.diccionarioId)?.valores.filter((v) => v.activo);

  if (campos.error) return <ErrorDe error={campos.error} />;
  if (!campos.data) return <p className="text-muted-foreground">Cargando…</p>;

  return (
    <Card className="mx-auto max-w-3xl">
      <SalirSinGuardar hayCambios={isDirty} guardado={creada} />
      <CardHeader>
        <CardTitle className="text-2xl">Nueva pieza</CardTitle>
        <CardDescription className="text-pretty">
          Registra una pieza en el catálogo. Basta la denominación: lo demás se puede completar después, y la ficha
          avisará qué falta. Al registrarla pasarás a agregar sus fotografías.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void form.handleSubmit((d) => crear.mutate(d))(e)} noValidate>
          <FieldGroup>
            <ErrorDe error={crear.error} />
            <FieldSet>
              <FieldLegend variant="label">Identificadores</FieldLegend>
              <FieldDescription>
                Opcionales: una pieza sin código I queda pendiente de asignación. En un tipo correlativo, deja el código
                vacío y se asigna el siguiente.
              </FieldDescription>
              {identificadores.fields.map((campo, i) => (
                <div key={campo.id} className="flex flex-wrap items-start gap-2">
                  {/* Sin tipo, la API rechaza la fila y el error se marca aquí: nunca se descarta un código escrito. */}
                  <Field className="w-56" data-invalid={Boolean(errores.identificadores?.[i]?.tipoId)}>
                    <NativeSelect
                      aria-label="Tipo de identificador"
                      {...form.register(`identificadores.${i}.tipoId`, { valueAsNumber: true })}
                    >
                      <NativeSelectOption value={0}>Tipo…</NativeSelectOption>
                      {tipos.data?.map((t) => (
                        <NativeSelectOption key={t.id} value={t.id}>
                          {t.nombre}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldError errors={[errores.identificadores?.[i]?.tipoId]} />
                  </Field>
                  <Field className="flex-1" data-invalid={Boolean(errores.identificadores?.[i]?.valor)}>
                    <Input aria-label="Código" placeholder="I-00123" {...form.register(`identificadores.${i}.valor`)} />
                    <FieldError errors={[errores.identificadores?.[i]?.valor]} />
                  </Field>
                  <Button type="button" variant="ghost" onClick={() => identificadores.remove(i)}>
                    Quitar
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => identificadores.append({ tipoId: 0, valor: "" })}
                >
                  Agregar identificador
                </Button>
              </div>
            </FieldSet>

            <Field data-invalid={Boolean(errores.estadoId)} className="max-w-sm">
              <FieldLabel htmlFor="estadoId">{estadoCampo?.etiqueta ?? "Estado de la pieza"}</FieldLabel>
              <NativeSelect
                id="estadoId"
                {...form.register("estadoId", { setValueAs: (v: string) => (v === "" ? null : Number(v)) })}
              >
                <NativeSelectOption value="">Sin estado</NativeSelectOption>
                {estados?.map((v) => (
                  <NativeSelectOption key={v.id} value={v.id}>
                    {v.etiqueta}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[errores.estadoId]} />
            </Field>

            <SugerenciasDeCampos campos={campos.data} form={form} />
            <CamposFicha form={form} campos={campos.data} registro bajoDenominacion={<AvisoDuplicado form={form} />} />

            <div className="sticky bottom-0 z-10 flex gap-2 border-t bg-card py-3">
              <Button type="submit" disabled={crear.isPending}>
                {crear.isPending ? "Guardando…" : "Registrar pieza"}
              </Button>
              <Button variant="ghost" asChild>
                <Link to="/piezas">Cancelar</Link>
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
