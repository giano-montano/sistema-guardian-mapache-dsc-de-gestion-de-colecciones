// Importación de términos a un tesauro desde Excel o CSV (RF-17). La hoja va directo al bucket con una URL prefirmada
// y la API la lee y la valida: si alguna fila tiene un error, se muestran todas y no se carga nada.
import { useState } from "react";
import { COLUMNAS_TESAURO, SEPARADOR_SINONIMOS, TIPOS_HOJA } from "@matp/esquemas";
import { useMutation } from "@tanstack/react-query";
import { CLAVES, ErrorDe, useAlGuardar } from "@/componentes/comunes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, ErrorDeApi, leer } from "@/lib/api";
import { subirAlBucket } from "@/lib/subir";

/** El tipo se decide por la extensión: Windows suele marcar un CSV como «application/vnd.ms-excel», o no marcarlo. */
const TIPO_POR_EXTENSION: Record<string, (typeof TIPOS_HOJA)[number]> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
};

/** La plantilla, en CSV con «;» y BOM, para que Excel en español la abra en columnas y con tildes. */
function descargarPlantilla() {
  const s = SEPARADOR_SINONIMOS;
  const filas = [
    Object.values(COLUMNAS_TESAURO),
    ["Cerámica", "", `Alfarería ${s} Barro cocido`, "Objetos de arcilla cocida", "300010669", ""],
    ["Loza", "Cerámica", "", "", "300010670", "300010669"],
  ];
  const texto = "﻿" + filas.map((f) => f.join(";")).join("\r\n") + "\r\n";
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  enlace.download = "plantilla-tesauro.csv";
  enlace.click();
  URL.revokeObjectURL(enlace.href);
}

export function ImportarTesauro({ tesauroId, nombre }: { tesauroId: number; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const alGuardar = useAlGuardar(CLAVES.tesauros, CLAVES.terminos);
  const param = { id: String(tesauroId) };
  const importar = useMutation({
    mutationFn: async (hoja: File) => {
      const tipoContenido = TIPO_POR_EXTENSION[hoja.name.split(".").pop()?.toLowerCase() ?? ""];
      if (!tipoContenido) throw new Error("Elige un archivo .xlsx, .xls o .csv");
      const firmada = await leer(
        api.vocabularios.tesauros[":id"].importacion.subida.$post({ param, json: { tipoContenido, bytes: hoja.size } }),
      );
      await subirAlBucket(firmada, hoja);
      return leer(
        api.vocabularios.tesauros[":id"].importacion.$post({
          param,
          json: { clave: firmada.clave, nombreArchivo: hoja.name },
        }),
      );
    },
    onSuccess: async ({ creados, omitidos, sinonimos }) => {
      setAbierto(false);
      setArchivo(null);
      const ya = omitidos ? `; ${omitidos} ya existían y no se tocaron` : "";
      await alGuardar(`${creados} términos y ${sinonimos} sinónimos importados${ya}`);
    },
  });
  const filasConError = importar.error instanceof ErrorDeApi ? importar.error.detalles : [];

  return (
    <Dialog
      open={abierto}
      onOpenChange={(a) => {
        setAbierto(a);
        if (!a) importar.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Importar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Importar términos a «{nombre}»</DialogTitle>
          <DialogDescription>
            Un Excel o CSV con la plantilla: la jerarquía va en «término genérico» (o en «código del genérico») y los
            sinónimos, separados con «{SEPARADOR_SINONIMOS}». Los términos que ya existen se omiten. Si alguna fila
            tiene un error, no se carga nada.
          </DialogDescription>
        </DialogHeader>
        <div className="my-4 space-y-4">
          <Button type="button" variant="link" className="h-auto p-0" onClick={descargarPlantilla}>
            Descargar la plantilla (CSV)
          </Button>
          <Field>
            <FieldLabel htmlFor={`importar-${tesauroId}`}>Archivo</FieldLabel>
            <Input
              id={`importar-${tesauroId}`}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                setArchivo(e.target.files?.[0] ?? null);
                importar.reset();
              }}
            />
            <FieldDescription>La primera fila tiene los títulos de las columnas.</FieldDescription>
          </Field>
          <ErrorDe error={importar.error} />
          {filasConError.length > 0 && (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="max-h-60 list-disc space-y-0.5 overflow-auto pl-4 text-xs">
                  {filasConError.map((d, i) => (
                    <li key={i}>
                      <span className="font-medium capitalize">{d.campo}:</span> {d.mensaje}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button disabled={!archivo || importar.isPending} onClick={() => archivo && importar.mutate(archivo)}>
            {importar.isPending ? "Importando…" : "Importar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
