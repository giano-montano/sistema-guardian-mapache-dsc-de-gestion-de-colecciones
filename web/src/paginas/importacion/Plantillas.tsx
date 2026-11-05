// Plantillas de mapeo reutilizables (RF-29). La precargada sale de los encabezados del perfil público del lab.
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type Columna, EditorMapeo } from "@/componentes/EditorMapeo";
import { Casilla, ErrorDe, useAlGuardar } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

export const CLAVE_PLANTILLAS = "plantillas-mapeo";
export const usePlantillas = () =>
  useQuery({ queryKey: [CLAVE_PLANTILLAS], queryFn: () => leer(api.importacion.plantillas.$get()) });

type PlantillaLeida = NonNullable<ReturnType<typeof usePlantillas>["data"]>[number];

export function Plantillas() {
  const plantillas = usePlantillas();
  const [elegida, setElegida] = useState<number | null>(null);
  const plantilla = plantillas.data?.find((p) => p.id === elegida);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="space-y-2">
        <ErrorDe error={plantillas.error} />
        {plantillas.data?.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setElegida(p.id)}
            className={`w-full rounded-md border p-3 text-left text-sm hover:bg-muted ${elegida === p.id ? "bg-muted" : ""}`}
          >
            <span className="font-medium">{p.nombre}</span>{" "}
            {p.precargada && <Badge variant="outline">Precargada</Badge>}
            {!p.activo && <Badge variant="outline">Inactiva</Badge>}
            <span className="block text-muted-foreground">{p.columnas.length} columnas</span>
          </button>
        ))}
        <p className="text-xs text-muted-foreground">
          Las plantillas nuevas se guardan desde una carga, con el mapeo que armaste para ese archivo.
        </p>
      </div>
      {plantilla ? (
        <EditarPlantilla key={plantilla.id} plantilla={plantilla} />
      ) : (
        <p className="text-sm text-muted-foreground">Elige una plantilla para ver o cambiar su mapeo.</p>
      )}
    </div>
  );
}

function EditarPlantilla({ plantilla }: { plantilla: PlantillaLeida }) {
  const { puede } = useSesion();
  const editable = puede("importacion:editar");
  const [nombre, setNombre] = useState(plantilla.nombre);
  const [activo, setActivo] = useState(plantilla.activo);
  const [columnas, setColumnas] = useState<Columna[]>(plantilla.columnas);
  const alGuardar = useAlGuardar(CLAVE_PLANTILLAS);
  const guardar = useMutation({
    mutationFn: () =>
      leer(
        api.importacion.plantillas[":id"].$put({
          param: { id: String(plantilla.id) },
          json: {
            nombre,
            descripcion: plantilla.descripcion,
            activo,
            columnas: columnas.filter((c) => c.encabezado.trim()),
          },
        }),
      ),
    onSuccess: () => alGuardar("Plantilla guardada"),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{plantilla.nombre}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          {plantilla.descripcion && <p className="text-sm text-muted-foreground">{plantilla.descripcion}</p>}
          <ErrorDe error={guardar.error} />
          <Field>
            <FieldLabel htmlFor="plantilla-nombre">Nombre</FieldLabel>
            <Input
              id="plantilla-nombre"
              value={nombre}
              disabled={!editable}
              onChange={(e) => setNombre(e.target.value)}
            />
          </Field>
          <Casilla checked={activo} disabled={!editable} onChange={(e) => setActivo(e.target.checked)}>
            Activa: se ofrece al cargar un archivo
          </Casilla>
          <EditorMapeo columnas={columnas} onCambio={setColumnas} editarEncabezados deshabilitado={!editable} />
          {editable && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setColumnas([...columnas, { encabezado: "", destino: null }])}>
                Agregar columna
              </Button>
              <Button onClick={() => guardar.mutate()} disabled={guardar.isPending || !nombre.trim()}>
                Guardar plantilla
              </Button>
            </div>
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
