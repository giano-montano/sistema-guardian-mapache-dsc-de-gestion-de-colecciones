// Componente `consulta`: los filtros por los campos configurables de la ficha (RF-42, RF-43). Cada filtro llega como
// `clave:valor` y se traduce según el tipo del campo en el catálogo. Todos se combinan con AND.
import { pool } from "../compartido/db";
import { ErrorDeNegocio } from "../http/errores";

/** Agrega una condición al WHERE: cada `$?` del SQL toma, en orden, uno de los valores como parámetro. */
export type Agregar = (sql: string, ...valores: unknown[]) => void;

/** Los específicos de un término, con él mismo. `union` (no `union all`) corta aunque hubiera un ciclo. */
export const conDescendientes = (tabla: "termino" | "coleccion" | "ubicacion") =>
  `(with recursive d (id) as (select $?::bigint union select x.id from ${tabla} x join d on x.padre_id = d.id)
    select id from d)`;

/** Traduce los filtros `clave:valor` a condiciones. `ocultos` son los campos que el rol no ve (RF-57). */
export async function filtrarPorCampos(filtros: string[], ocultos: ReadonlySet<string>, agregar: Agregar) {
  if (!filtros.length) return;
  const pares = filtros.map((f) => {
    const i = f.indexOf(":");
    return { clave: f.slice(0, i), valor: f.slice(i + 1).trim() };
  });
  const { rows } = await pool.query<{
    id: number;
    clave: string;
    etiqueta: string;
    tipo: string;
    activo: boolean;
    tesauroId: number | null;
  }>(
    `select id::int, clave, etiqueta, tipo, activo, tesauro_id::int as "tesauroId"
       from campo_ficha where clave = any($1::text[])`,
    [pares.map((p) => p.clave)],
  );
  const campos = new Map(rows.map((c) => [c.clave, c]));
  // Los términos pedidos, con su tesauro: uno de otro tesauro (o inexistente) es un error, no una búsqueda vacía.
  const ids = pares.flatMap((p) => (/^[1-9][0-9]*$/.test(p.valor) ? [p.valor] : []));
  const tesauroDe = new Map(
    ids.length
      ? (
          await pool.query<{ id: number; tesauroId: number }>(
            `select id::int, tesauro_id::int as "tesauroId" from termino where id = any($1::bigint[])`,
            [ids],
          )
        ).rows.map((t) => [String(t.id), t.tesauroId])
      : [],
  );

  const detalles: { campo: string; mensaje: string }[] = [];
  const error = (mensaje: string) => detalles.push({ campo: "campo", mensaje });
  for (const { clave, valor } of pares) {
    const campo = campos.get(clave);
    // Un campo oculto para el rol se trata como si no existiera: no se revela ni se puede usar para deducir valores.
    if (!campo || ocultos.has(clave)) {
      error(`El campo «${clave}» no existe en el catálogo de la ficha`);
      continue;
    }
    if (!campo.activo) {
      error(`«${campo.etiqueta}» está inactivo`);
      continue;
    }
    const entero = /^[1-9][0-9]*$/.test(valor) ? valor : null;
    switch (campo.tipo) {
      case "termino":
        if (!entero || tesauroDe.get(entero) !== campo.tesauroId)
          error(`Elige un término del tesauro para «${campo.etiqueta}»`);
        else
          agregar(
            `exists (select 1 from asignacion_termino a
                      where a.pieza_id = p.id and a.campo_id = $? and a.termino_id in ${conDescendientes("termino")})`,
            campo.id,
            entero,
          );
        break;
      case "diccionario":
        if (!entero) error(`Elige un valor de la lista para «${campo.etiqueta}»`);
        else agregar("p.valores ->> $? = $?", clave, entero);
        break;
      case "texto":
      case "texto_largo":
      case "medida":
        agregar(
          "strpos(lower(public.matp_unaccent(p.valores ->> $?)), lower(public.matp_unaccent($?))) > 0",
          clave,
          valor,
        );
        break;
      case "fecha":
        agregar("p.valores ->> $? = $?", clave, valor);
        break;
      case "numero":
        if (valor === "" || !Number.isFinite(Number(valor))) error(`«${campo.etiqueta}» se filtra por un número`);
        else agregar("p.valores -> $? = to_jsonb($?::numeric)", clave, Number(valor));
        break;
      case "si_no":
        if (valor !== "si" && valor !== "no") error(`«${campo.etiqueta}» se filtra por «si» o «no»`);
        else agregar("p.valores -> $? = to_jsonb($?::boolean)", clave, valor === "si");
        break;
      default:
        // Los campos del sistema (colección, ubicación, estado…) tienen su propio filtro.
        error(`«${campo.etiqueta}» se filtra con su propio filtro, no por campo`);
    }
  }
  if (detalles.length) throw new ErrorDeNegocio(400, "Revisa los filtros de la búsqueda", detalles);
}
