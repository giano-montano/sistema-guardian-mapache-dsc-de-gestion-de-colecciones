// Editor del mapeo de columnas (RF-29): a qué campo de la ficha o tipo de identificador va cada columna del Excel.
// Una columna sin destino no se pierde: va a los datos de origen de la pieza (RF-37). Lo usan el lote y las plantillas.
import type { ColumnaMapeo } from "@matp/esquemas";
import { useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import { CLAVES, useCampos } from "@/componentes/comunes";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, leer } from "@/lib/api";

export type Columna = z.infer<typeof ColumnaMapeo>;

/** Los campos del sistema que se importan desde una columna; los demás (estado, identificadores) tienen su flujo. */
const SISTEMA_IMPORTABLE = new Set(["denominacion", "coleccion", "ubicacion", "regimen_tenencia", "estado"]);

const aTexto = (d: Columna["destino"]) =>
  !d ? "" : "campo" in d ? `campo:${d.campo}` : `identificador:${d.identificador}`;
const deTexto = (t: string): Columna["destino"] => {
  if (!t) return null;
  const [tipo, valor] = t.split(":") as [string, string];
  return tipo === "campo" ? { campo: valor } : { identificador: Number(valor) };
};

export function EditorMapeo({
  columnas,
  onCambio,
  editarEncabezados = false,
  deshabilitado = false,
}: {
  columnas: Columna[];
  onCambio: (columnas: Columna[]) => void;
  /** En una plantilla, los encabezados se escriben; en un lote, son los del archivo. */
  editarEncabezados?: boolean;
  deshabilitado?: boolean;
}) {
  const campos = useCampos();
  const tipos = useQuery({
    queryKey: [CLAVES.tipos],
    queryFn: () => leer(api.configuracion["tipos-identificador"].$get()),
  });
  const opcionesCampo = (campos.data ?? []).filter(
    (c) => c.activo && (c.tipo !== "sistema" || SISTEMA_IMPORTABLE.has(c.clave)),
  );
  const cambiar = (i: number, columna: Partial<Columna>) =>
    onCambio(columnas.map((c, j) => (j === i ? { ...c, ...columna } : c)));

  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Columna del Excel</TableHead>
            <TableHead>Va a</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {columnas.map((c, i) => (
            <TableRow key={i}>
              <TableCell className="w-1/2">
                {editarEncabezados ? (
                  <Input
                    aria-label="Encabezado"
                    value={c.encabezado}
                    disabled={deshabilitado}
                    onChange={(e) => cambiar(i, { encabezado: e.target.value })}
                  />
                ) : (
                  c.encabezado
                )}
              </TableCell>
              <TableCell>
                <NativeSelect
                  aria-label={`Destino de ${c.encabezado}`}
                  value={aTexto(c.destino)}
                  disabled={deshabilitado}
                  onChange={(e) => cambiar(i, { destino: deTexto(e.target.value) })}
                  className="w-full"
                >
                  <NativeSelectOption value="">— Solo datos de origen</NativeSelectOption>
                  <optgroup label="Campos de la ficha">
                    {opcionesCampo.map((campo) => (
                      <NativeSelectOption key={campo.clave} value={`campo:${campo.clave}`}>
                        {campo.etiqueta}
                      </NativeSelectOption>
                    ))}
                  </optgroup>
                  <optgroup label="Identificadores">
                    {tipos.data?.map((t) => (
                      <NativeSelectOption key={t.id} value={`identificador:${t.id}`}>
                        {t.nombre}
                      </NativeSelectOption>
                    ))}
                  </optgroup>
                </NativeSelect>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
