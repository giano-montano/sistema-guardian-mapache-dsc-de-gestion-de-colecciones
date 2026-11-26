// Formulario de la ficha de una pieza, armado con el catálogo de campos vigente (RF-01, RF-54): lo usan el registro y
// la edición. Los campos de tesauro eligen términos con el buscador (RF-19) y los de diccionario, de su lista (RF-18).
// La API valida todo contra el catálogo (RF-12) y sus mensajes se marcan en el campo que corresponde.
import type { ReactNode } from "react";
import type { ValorCampo as EsquemaValor } from "@matp/esquemas";
import { Controller, type UseFormReturn } from "react-hook-form";
import { BuscadorTermino, type TerminoElegido } from "@/componentes/BuscadorTermino";
import { useColecciones, useDiccionarios, useRegimenes, useUbicaciones } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useSesion } from "@/lib/sesion";
import type { z } from "zod";

export type ValorCampo = z.infer<typeof EsquemaValor>;

export interface Campo {
  id: number;
  clave: string;
  etiqueta: string;
  tipo: string;
  grupo: string;
  obligatorio: boolean;
  activo: boolean;
  tesauroId: number | null;
  diccionarioId: number | null;
}

/** En el formulario, un campo de tesauro guarda los términos con su etiqueta, para mostrarlos. */
type ValorEnFormulario = ValorCampo | TerminoElegido[];

/** El mismo tipo en el registro y en la edición: los identificadores y el estado solo se llenan al registrar. */
export interface DatosFicha {
  denominacion: string;
  identificadores: { tipoId: number; valor: string }[];
  estadoId: number | null;
  coleccionId: number | null;
  regimenId: number | null;
  condicionesUso: string;
  ubicacionId: number | null;
  valores: Record<string, ValorEnFormulario>;
}

/** Los valores como los espera la API: los términos, por id. */
export const valoresParaApi = (valores: DatosFicha["valores"]): Record<string, ValorCampo> =>
  Object.fromEntries(
    Object.entries(valores).map(([clave, v]) => [
      clave,
      Array.isArray(v) ? v.map((t) => (typeof t === "number" ? t : t.id)) : v,
    ]),
  );

/** Los campos que se llenan en el formulario: los activos que no son del sistema, o los que ya tienen valor. */
export const camposEditables = (campos: Campo[], valores: DatosFicha["valores"] = {}) =>
  campos.filter((c) => c.tipo !== "sistema" && (c.activo || (valores[c.clave] ?? null) !== null));

/** Agrupa como el catálogo: por `grupo`, en el orden en que aparecen. */
export function porGrupo<T extends { grupo: string }>(campos: T[]) {
  const grupos = new Map<string, T[]>();
  for (const c of campos) grupos.set(c.grupo, [...(grupos.get(c.grupo) ?? []), c]);
  return [...grupos];
}

const aId = (v: string) => (v === "" ? null : Number(v));
const marca = (c: { obligatorio: boolean; activo: boolean }) =>
  `${c.obligatorio ? " *" : ""}${c.activo ? "" : " (inactivo)"}`;

/**
 * Un desplegable de ids, con «—» para no elegir nada. Muestra el elegido aunque esté inactivo. Si no es `vaciable`,
 * la opción vacía solo aparece mientras no hay nada elegido.
 */
function SelectorId({
  id,
  valor,
  onCambio,
  opciones,
  sinValor = "—",
  vaciable = true,
}: {
  id: string;
  valor: number | null;
  onCambio: (v: number | null) => void;
  opciones: { id: number; nombre: string; activo: boolean }[];
  sinValor?: string;
  vaciable?: boolean;
}) {
  return (
    <NativeSelect id={id} value={valor ?? ""} onChange={(e) => onCambio(aId(e.target.value))}>
      {(vaciable || valor === null) && <NativeSelectOption value="">{sinValor}</NativeSelectOption>}
      {opciones
        .filter((o) => o.activo || o.id === valor)
        .map((o) => (
          <NativeSelectOption key={o.id} value={o.id}>
            {o.nombre}
            {o.activo ? "" : " (inactivo)"}
          </NativeSelectOption>
        ))}
    </NativeSelect>
  );
}

/** Varios términos de un tesauro: los elegidos como etiquetas y el buscador para agregar otro. */
function SelectorTerminos({
  tesauroId,
  valor,
  onCambio,
  etiqueta,
}: {
  tesauroId: number;
  valor: TerminoElegido[];
  onCambio: (v: TerminoElegido[]) => void;
  etiqueta: string;
}) {
  return (
    <div className="space-y-2">
      {valor.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {valor.map((t) => (
            <Badge key={t.id} variant="secondary" className="gap-1">
              {t.etiqueta}
              <button
                type="button"
                aria-label={`Quitar «${t.etiqueta}»`}
                className="text-muted-foreground hover:text-foreground"
                onClick={() => onCambio(valor.filter((x) => x.id !== t.id))}
              >
                ×
              </button>
            </Badge>
          ))}
        </div>
      )}
      <BuscadorTermino
        tesauroId={tesauroId}
        elegido={null}
        excluir={valor.map((t) => t.id)}
        etiqueta={etiqueta}
        onElegir={(t) => t && onCambio([...valor, t])}
      />
    </div>
  );
}

/** `registro`: al crear la pieza, sin régimen elegido recibe el de su colección (RF-09); al editar, no. */
export function CamposFicha({
  form,
  campos: todos,
  registro = false,
  bajoDenominacion,
}: {
  form: UseFormReturn<DatosFicha>;
  campos: Campo[];
  registro?: boolean;
  /** Algo que va justo debajo de la denominación (el aviso de posible duplicado al registrar). */
  bajoDenominacion?: ReactNode;
}) {
  // Lo que el rol no ve (RF-57) no se muestra: llegaría vacío. La API tampoco deja cambiarlo.
  const { ve } = useSesion();
  const campos = todos.filter((c) => ve(c.clave));
  const colecciones = useColecciones();
  const regimenes = useRegimenes();
  const ubicaciones = useUbicaciones();
  const diccionarios = useDiccionarios();
  const errores = form.formState.errors;
  const base = (clave: string) => campos.find((c) => c.clave === clave);
  const etiquetaBase = (clave: string, porOmision: string) => {
    const c = base(clave);
    return c ? `${c.etiqueta}${marca(c)}` : porOmision;
  };
  const error = (clave: string) => errores.valores?.[clave];
  const valoresActuales = form.getValues("valores");

  return (
    <FieldGroup>
      <Field data-invalid={Boolean(errores.denominacion)}>
        <FieldLabel htmlFor="denominacion">{etiquetaBase("denominacion", "Denominación")}</FieldLabel>
        <Input id="denominacion" {...form.register("denominacion")} />
        <FieldError errors={[errores.denominacion]} />
        {bajoDenominacion}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        {ve("coleccion") && (
          <Field data-invalid={Boolean(errores.coleccionId)}>
            <FieldLabel htmlFor="coleccionId">{etiquetaBase("coleccion", "Colección")}</FieldLabel>
            <Controller
              control={form.control}
              name="coleccionId"
              render={({ field }) => (
                <SelectorId
                  id="coleccionId"
                  valor={field.value}
                  onCambio={field.onChange}
                  sinValor="Sin colección"
                  opciones={colecciones.data?.map((c) => ({ id: c.id, nombre: c.ruta, activo: c.activo })) ?? []}
                />
              )}
            />
            <FieldError errors={[errores.coleccionId]} />
          </Field>
        )}
        {ve("regimen_tenencia") && (
          <Field data-invalid={Boolean(errores.regimenId)}>
            <FieldLabel htmlFor="regimenId">{etiquetaBase("regimen_tenencia", "Régimen de tenencia")}</FieldLabel>
            <Controller
              control={form.control}
              name="regimenId"
              render={({ field }) => (
                <SelectorId
                  id="regimenId"
                  valor={field.value}
                  onCambio={field.onChange}
                  sinValor={registro ? "El de la colección, o ninguno" : "Ninguno"}
                  opciones={regimenes.data ?? []}
                />
              )}
            />
            <FieldError errors={[errores.regimenId]} />
          </Field>
        )}
      </div>
      {ve("regimen_tenencia") && (
        <Field data-invalid={Boolean(errores.condicionesUso)}>
          <FieldLabel htmlFor="condicionesUso">Condiciones de uso del régimen</FieldLabel>
          <Textarea
            id="condicionesUso"
            rows={2}
            placeholder="Restricciones de fotografía, de publicación…"
            {...form.register("condicionesUso")}
          />
          <FieldError errors={[errores.condicionesUso]} />
        </Field>
      )}
      {ve("ubicacion") && (
        <Field data-invalid={Boolean(errores.ubicacionId)}>
          <FieldLabel htmlFor="ubicacionId">{etiquetaBase("ubicacion", "Ubicación")}</FieldLabel>
          <Controller
            control={form.control}
            name="ubicacionId"
            render={({ field }) => (
              <SelectorId
                id="ubicacionId"
                valor={field.value}
                onCambio={field.onChange}
                sinValor="Sin ubicación"
                // Una ubicación registrada se cambia, pero no se quita: el historial no admite «ninguna» (RF-25, RF-26).
                vaciable={false}
                opciones={ubicaciones.data?.map((u) => ({ id: u.id, nombre: u.ruta, activo: u.activo })) ?? []}
              />
            )}
          />
          <FieldError errors={[errores.ubicacionId]} />
        </Field>
      )}

      {porGrupo(camposEditables(campos, valoresActuales)).map(([grupo, delGrupo]) => (
        <FieldSet key={grupo}>
          <FieldLegend>{grupo}</FieldLegend>
          {delGrupo.map((c) => {
            const id = `campo-${c.clave}`;
            const etiqueta = `${c.etiqueta}${marca(c)}`;
            const nombre = `valores.${c.clave}` as const;
            let control;
            if (c.tipo === "texto_largo") control = <Textarea id={id} rows={4} {...form.register(nombre)} />;
            else if (c.tipo === "texto" || c.tipo === "medida")
              control = (
                <Input
                  id={id}
                  placeholder={c.tipo === "medida" ? "30 × 20 cm" : undefined}
                  {...form.register(nombre)}
                />
              );
            else if (c.tipo === "fecha") control = <Input id={id} type="date" {...form.register(nombre)} />;
            else if (c.tipo === "numero")
              control = (
                <Input
                  id={id}
                  type="number"
                  step="any"
                  {...form.register(nombre, { setValueAs: (v: string | number) => (v === "" ? null : Number(v)) })}
                />
              );
            else
              control = (
                <Controller
                  control={form.control}
                  name={nombre}
                  render={({ field }) => {
                    if (c.tipo === "termino" && c.tesauroId === null)
                      return (
                        <p className="text-sm text-muted-foreground">
                          Aún no tiene un tesauro: se asocia en Configuración › Campos de la ficha.
                        </p>
                      );
                    if (c.tipo === "termino")
                      return (
                        <SelectorTerminos
                          tesauroId={c.tesauroId!}
                          etiqueta={c.etiqueta}
                          valor={Array.isArray(field.value) ? (field.value as TerminoElegido[]) : []}
                          onCambio={field.onChange}
                        />
                      );
                    if (c.tipo === "si_no")
                      return (
                        <NativeSelect
                          id={id}
                          value={field.value === null || field.value === undefined ? "" : String(field.value)}
                          onChange={(e) => field.onChange(e.target.value === "" ? null : e.target.value === "true")}
                        >
                          <NativeSelectOption value="">—</NativeSelectOption>
                          <NativeSelectOption value="true">Sí</NativeSelectOption>
                          <NativeSelectOption value="false">No</NativeSelectOption>
                        </NativeSelect>
                      );
                    const valores = diccionarios.data?.find((d) => d.id === c.diccionarioId)?.valores ?? [];
                    return (
                      <SelectorId
                        id={id}
                        valor={typeof field.value === "number" ? field.value : null}
                        onCambio={field.onChange}
                        opciones={valores.map((v) => ({ id: v.id, nombre: v.etiqueta, activo: v.activo }))}
                      />
                    );
                  }}
                />
              );
            return (
              <Field key={c.clave} data-invalid={Boolean(error(c.clave))}>
                <FieldLabel htmlFor={id}>{etiqueta}</FieldLabel>
                {control}
                <FieldError errors={[error(c.clave)]} />
              </Field>
            );
          })}
        </FieldSet>
      ))}
    </FieldGroup>
  );
}
