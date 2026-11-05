// Cómo se muestra un registro de auditoría (RNF-11): quién, cuándo, qué operación y los valores anterior y nuevo.
// Lo usan la pantalla de la auditoría y el historial de la ficha.
import { fecha } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";

export interface Registro {
  id: number;
  fecha: string;
  usuario: string | null;
  entidad: string;
  registroId: string;
  operacion: string;
  anterior: Record<string, unknown> | null;
  nuevo: Record<string, unknown> | null;
  motivo: string | null;
  /** Los cambios de una pieza como se leen; null en otras entidades (se muestran tal como se guardaron). */
  legible?: { campo: string; anterior: string | null; nuevo: string | null }[] | null;
}

export const OPERACIONES: Record<string, string> = {
  crear: "Crear",
  editar: "Editar",
  baja: "Baja",
  restaurar: "Restaurar",
  activar: "Activar",
  desactivar: "Desactivar",
  cambiar_rol: "Cambiar el rol",
  eliminar: "Eliminar",
  normalizar: "Normalizar",
  corregir: "Corregir",
  importar: "Importar",
  restablecer_contrasena: "Restablecer la contraseña",
  cambiar_contrasena: "Cambiar la contraseña",
};

/** Un valor del registro, compacto: los objetos como JSON, cortados si son muy largos. */
function valor(v: unknown) {
  const texto = typeof v === "string" ? v : JSON.stringify(v);
  return texto.length > 160 ? `${texto.slice(0, 160)}…` : texto;
}

/** Un valor legible: vacío se muestra como «vacío», en gris. */
const Valor = ({ v }: { v: string | null }) =>
  v === null ? <span className="text-muted-foreground italic">vacío</span> : <span>{v}</span>;

/**
 * Los cambios del registro. De una pieza, como se leen: «Colección: antes → después», con nombres y no ids. De otras
 * entidades, clave por clave tal como se guardaron.
 */
export function Cambios({ registro }: { registro: Registro }) {
  if (registro.legible) {
    if (!registro.legible.length) return <span className="text-muted-foreground">Sin cambios en los datos.</span>;
    const alta = !registro.anterior || !Object.keys(registro.anterior).length;
    return (
      <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {registro.legible.map((l, i) => (
          <div key={`${i}-${l.campo}`} className="contents">
            <dt className="text-muted-foreground">{l.campo}</dt>
            <dd className="break-words">
              {alta ? (
                <Valor v={l.nuevo} />
              ) : (
                <>
                  {l.anterior === null ? (
                    <Valor v={null} />
                  ) : (
                    <span className="text-muted-foreground line-through decoration-muted-foreground/60">
                      {l.anterior}
                    </span>
                  )}{" "}
                  <span aria-label="cambia a" className="text-muted-foreground">
                    →
                  </span>{" "}
                  <Valor v={l.nuevo} />
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  const claves = [...new Set([...Object.keys(registro.anterior ?? {}), ...Object.keys(registro.nuevo ?? {})])];
  if (!claves.length) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="space-y-0.5">
      {claves.map((k) => (
        <li key={k} className="break-all font-mono text-xs">
          <span className="text-muted-foreground">{k}:</span>{" "}
          {registro.anterior && k in registro.anterior && (
            <>
              <span className="line-through">{valor(registro.anterior[k])}</span> →{" "}
            </>
          )}
          {registro.nuevo && k in registro.nuevo ? valor(registro.nuevo[k]) : <em>(quitado)</em>}
        </li>
      ))}
    </ul>
  );
}

export function Operacion({ registro }: { registro: Registro }) {
  return (
    <div className="space-y-1 text-sm">
      <Badge variant="secondary">{OPERACIONES[registro.operacion] ?? registro.operacion}</Badge>
      <p className="text-muted-foreground">
        {registro.usuario ?? "Sistema"} · {fecha(registro.fecha)}
      </p>
      {registro.motivo && <p>Motivo: {registro.motivo}</p>}
    </div>
  );
}
