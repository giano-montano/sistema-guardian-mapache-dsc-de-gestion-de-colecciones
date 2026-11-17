// Componente `ia`: la búsqueda semántica (RIA-02) y la extracción de datos desde texto libre (RIA-01). Solo lee: la IA
// propone y el usuario guarda con las rutas del núcleo, que validan y auditan (RNF-16).
import {
  MAXIMO_TEXTO_SUGERENCIAS,
  MINIMO_TEXTO_SUGERENCIAS,
  type BusquedaSemantica,
  type Propuesta,
  ResultadoParecidas,
  ResultadoSemantico,
} from "@matp/esquemas";
import { z } from "zod";
import { pool, type Tx, transaccion } from "../compartido/db";
import { firmador, mediosConfigurados } from "../compartido/medios";
import { paraComparar } from "../compartido/normalizar";
import { config } from "../config";
import { condicionesDeBusqueda } from "../consulta/servicio";
import { ErrorDeNegocio } from "../http/errores";
import type { Principal } from "../http/tipos";
import { estadoIndice, FIRMA } from "./indice";
import { proveedor } from "./proveedores";

/**
 * El HNSW devuelve hnsw.ef_search candidatos (40 por omisión) antes de los filtros: con el escaneo iterativo de pgvector
 * sigue buscando hasta juntar las piezas pedidas que cumplan las condiciones. Solo vale en la transacción en curso.
 */
const ajustarBusquedaVectorial = (tx: Tx) =>
  tx.query(`select set_config('hnsw.ef_search', '100', true), set_config('hnsw.iterative_scan', 'strict_order', true)`);

// ---------------------------------------------------------------- búsqueda semántica (RIA-02)

/** Los filtros de la lista de piezas que la búsqueda por significado también respeta (EI-01). */
export type FiltrosSemanticos = Omit<z.infer<typeof BusquedaSemantica>, "q" | "limite" | "minimo">;

/**
 * Las piezas más cercanas en significado a la consulta, entre las que el usuario puede ver: las condiciones salen de
 * `consulta` (el C4: `ia → consulta`), así que valen los mismos permisos que en la búsqueda normal. Solo cuentan los
 * vectores con la firma vigente: si un rol pasó a ocultar un campo, los calculados con ese campo no se usan.
 */
export async function buscarPorSignificado(
  q: string,
  limite: number,
  principal: Principal,
  { minimo, filtros }: { minimo?: number; filtros?: FiltrosSemanticos } = {},
): Promise<z.infer<typeof ResultadoSemantico>> {
  const ia = proveedor();
  const [vector] = await ia.embeddings([q]);
  // La consulta escrita va al vector, no a las condiciones: aquí solo entran los filtros de la lista. Siempre activas.
  const { condiciones, params } = await condicionesDeBusqueda({ ...filtros, estado: "activas" }, principal);
  const n = params.length;
  // Sin `minimo` (o con 0) no se descarta nada: la distancia coseno nunca pasa de 2.
  const distanciaMaxima = minimo ? 1 - minimo : 2;
  const rows = await transaccion(async (tx) => {
    await ajustarBusquedaVectorial(tx);
    // Primero las `limite` más cercanas que el usuario puede ver y después el corte: así el escaneo del índice se
    // detiene al juntarlas, aunque pocas pasen el mínimo.
    const r = await tx.query<{
      id: number;
      denominacion: string;
      identificadores: string | null;
      distancia: number;
    }>(
      `select * from (
         select p.id::int, p.denominacion,
                (select string_agg(t.nombre || ': ' || i.valor_original, ' · ' order by t.orden, i.id)
                   from identificador i join tipo_identificador t on t.id = i.tipo_id where i.pieza_id = p.id) as identificadores,
                (e.vector <=> $${n + 1}::vector) as distancia
           from embedding_pieza e join pieza p on p.id = e.pieza_id
          where ${condiciones.join(" and ")} and e.modelo = $${n + 2} and e.firma = ${FIRMA}
          order by e.vector <=> $${n + 1}::vector
          limit $${n + 3}) cercanas
        where distancia <= $${n + 4}
        order by distancia`,
      [...params, JSON.stringify(vector), ia.modeloEmbeddings, limite, distanciaMaxima],
    );
    return r.rows;
  });
  const oculto = principal.ocultos.has("identificadores");
  return {
    items: rows.map(({ distancia, ...r }) => ({
      ...r,
      identificadores: oculto ? null : r.identificadores,
      similitud: Math.round((1 - distancia) * 1000) / 1000,
    })),
    sinIndexar: (await estadoIndice(ia.modeloEmbeddings)).pendientes,
  };
}

// ---------------------------------------------------------------- piezas parecidas (EI-02)

/**
 * Las piezas más cercanas a una pieza, entre las que el usuario puede ver. Usa el vector que la pieza ya tiene: no llama
 * al proveedor, así que funciona aunque esté caído. Si la pieza no tiene su vector al día, responde `pendiente` y la SPA
 * pide indexarla (EI-03). Las condiciones, la visibilidad y las fotos son las de `consulta`.
 */
export async function piezasParecidas(
  piezaId: number,
  limite: number,
  minimo: number | undefined,
  principal: Principal,
): Promise<z.infer<typeof ResultadoParecidas>> {
  const ia = proveedor(); // sin la IA habilitada, 503 como el resto
  const { rows: existe } = await pool.query<{ baja: boolean }>(
    `select baja_en is not null as baja from pieza where id = $1`,
    [piezaId],
  );
  // Como en la ficha: una pieza dada de baja solo existe para quien puede restaurarla (RF-13).
  if (!existe[0] || (existe[0].baja && !principal.permisos.has("piezas:aprobar")))
    throw new ErrorDeNegocio(404, "La pieza no existe");
  if (existe[0].baja) return { items: [], pendiente: false };

  // El vector de la pieza, solo si es vigente: el mismo modelo y la misma firma, y calculado sobre su última versión.
  const { rows: origen } = await pool.query<{ vector: string }>(
    `select e.vector::text as vector from embedding_pieza e join pieza p on p.id = e.pieza_id
      where e.pieza_id = $1 and e.modelo = $2 and e.firma = ${FIRMA} and e.version >= p.modificado_en`,
    [piezaId, ia.modeloEmbeddings],
  );
  if (!origen[0]) return { items: [], pendiente: true };

  const { condiciones, params } = await condicionesDeBusqueda({ estado: "activas" }, principal);
  const n = params.length;
  const distanciaMaxima = 1 - (minimo ?? config.ia().umbralParecidas);
  const rows = await transaccion(async (tx) => {
    await ajustarBusquedaVectorial(tx);
    // Primero las `limite` más cercanas que el usuario puede ver y después el corte por parecido: así el escaneo del
    // índice se detiene al juntarlas, aunque haya pocas por encima del umbral (una pieza aislada no recorre todo).
    const r = await tx.query<{ id: number; denominacion: string; distancia: number; claveFoto: string | null }>(
      `select * from (
         select p.id::int, p.denominacion, (e.vector <=> $${n + 1}::vector) as distancia,
                (select coalesce(a.clave_miniatura, a.clave) from adjunto a
                  where a.pieza_id = p.id and a.principal and a.retirado_en is null) as "claveFoto"
           from embedding_pieza e join pieza p on p.id = e.pieza_id
          where ${condiciones.join(" and ")} and p.id <> $${n + 2} and e.modelo = $${n + 3} and e.firma = ${FIRMA}
          order by e.vector <=> $${n + 1}::vector
          limit $${n + 4}) cercanas
        where distancia <= $${n + 5}
        order by distancia`,
      [...params, origen[0]!.vector, piezaId, ia.modeloEmbeddings, limite, distanciaMaxima],
    );
    return r.rows;
  });
  // Sin bucket configurado la lista sigue funcionando: solo no muestra fotos.
  const firmar =
    rows.some((r) => r.claveFoto) && !principal.ocultos.has("fotos") && mediosConfigurados() ? firmador() : null;
  return {
    items: await Promise.all(
      rows.map(async ({ claveFoto, distancia, ...r }) => ({
        ...r,
        // De 0 a 1: un redondeo o una norma algo distinta no deben dar -0 % ni más de 100 %.
        similitud: Math.round(Math.min(1, Math.max(0, 1 - distancia)) * 1000) / 1000,
        miniatura: firmar && claveFoto ? await firmar.lectura(claveFoto) : null,
      })),
    ),
    pendiente: false,
  };
}

// ---------------------------------------------------------------- extracción desde texto libre (RIA-01)

const RespuestaLlm = z.object({
  items: z
    .array(
      z.object({
        field: z.string(),
        value: z.union([z.string(), z.number(), z.boolean()]).transform(String),
        confidence: z.coerce.number().catch(0.5),
        source: z.string().catch(""),
      }),
    )
    .catch([]),
  // EI-06: preguntas que el modelo propone; si falta o viene mal, no hay preguntas.
  preguntas: z.array(z.object({ field: z.string(), pregunta: z.string() })).catch([]),
});

/** Cuántas preguntas como máximo y qué tan largas (EI-06): son una ayuda corta, no un cuestionario. */
const MAX_PREGUNTAS = 3;
const MAX_LARGO_PREGUNTA = 200;

interface CampoExtraible {
  id: number;
  clave: string;
  etiqueta: string;
  tipo: string;
  tesauroId: number | null;
  diccionarioId: number | null;
}

type Prop = z.infer<typeof Propuesta>;

/**
 * Propone datos para la ficha a partir de un texto (RIA-01). Solo los campos de la ficha que el usuario ve; cada
 * propuesta trae la frase que la sustenta y lo que la pieza ya tiene. Lo que ya está registrado no se propone.
 * Con `soloVacios` (EI-04) solo se proponen los campos que están vacíos, y los de texto largo no son destino: son la
 * fuente del texto.
 * EI-06: con `piezaId` nulo no hay pieza (se está registrando una) y nada «ya registrado» que comparar; `claves` limita
 * los campos destino a los que están vacíos en el formulario; `conPreguntas` pide al modelo hasta 3 preguntas.
 */
export async function extraer(
  piezaId: number | null,
  texto: string,
  principal: Principal,
  {
    soloVacios = false,
    claves,
    conPreguntas = false,
  }: { soloVacios?: boolean; claves?: string[]; conPreguntas?: boolean } = {},
) {
  const ia = proveedor();
  let pieza: { valores: Record<string, unknown> } | undefined = { valores: {} };
  if (piezaId !== null) {
    const { rows: piezas } = await pool.query<{ valores: Record<string, unknown> }>(
      `select valores from pieza where id = $1 and baja_en is null`,
      [piezaId],
    );
    pieza = piezas[0];
  }
  if (!pieza) throw new ErrorDeNegocio(404, "La pieza no existe");

  const { rows: visibles } = await pool.query<CampoExtraible>(
    `select id::int, clave, etiqueta, tipo, tesauro_id::int as "tesauroId", diccionario_id::int as "diccionarioId"
       from campo_ficha where activo and tipo <> 'sistema' and not clave = any($1::text[]) order by orden, id`,
    [[...principal.ocultos]],
  );
  const sinFuentes = soloVacios ? visibles.filter((c) => c.tipo !== "texto_largo") : visibles;
  const campos = claves ? sinFuentes.filter((c) => claves.includes(c.clave)) : sinFuentes;
  const { rows: opciones } = await pool.query<{ campo: number; id: number; etiqueta: string }>(
    `select c.id::int as campo, v.id::int, v.etiqueta
       from campo_ficha c join valor_diccionario v on v.diccionario_id = c.diccionario_id and v.activo
      where c.id = any($1::bigint[])
     union all
     select c.id::int, t.id::int, t.etiqueta
       from campo_ficha c
       join lateral (select id, etiqueta from termino where tesauro_id = c.tesauro_id and activo order by etiqueta limit 300) t on true
      where c.id = any($1::bigint[])`,
    [campos.map((c) => c.id)],
  );
  const opcionesDe = (c: CampoExtraible) => opciones.filter((o) => o.campo === c.id);

  const descripcion = campos
    .map((c) => {
      let extra = "";
      if (c.tipo === "diccionario")
        extra = ` Valores permitidos: ${opcionesDe(c)
          .map((o) => o.etiqueta)
          .join(" | ")}.`;
      if (c.tipo === "termino")
        extra = ` Usa preferentemente uno de estos términos: ${opcionesDe(c)
          .map((o) => o.etiqueta)
          .join(" | ")}.`;
      if (c.tipo === "fecha") extra = " Formato AAAA-MM-DD; si solo hay año o siglo, no lo uses aquí.";
      if (c.tipo === "numero") extra = " Solo el número.";
      return `- "${c.clave}": ${c.etiqueta}.${extra}`;
    })
    .join("\n");
  const sistema = `Eres un asistente de catalogación del Museo de Artes y Tradiciones Populares (Perú).
Extrae del texto SOLO información explícita que corresponda a campos de la ficha de una pieza. No inventes ni deduzcas datos que no estén.
En los campos con lista de valores o de términos, usa uno solo si el texto dice lo mismo con otras palabras; si el texto no lo dice, omite el campo: no elijas el valor más parecido ni lo infieras del tipo de pieza.
Para cada dato devuelve: field (la clave exacta), value (el valor, en español), confidence (de 0 a 1) y source (la frase literal del texto que lo sustenta).
Campos disponibles:
${descripcion}
${
  conPreguntas
    ? `Además, devuelve en "preguntas" hasta ${MAX_PREGUNTAS} preguntas cortas, en español, SOLO sobre campos de la lista que el texto menciona de forma incompleta o ambigua (por ejemplo, el texto dice «probablemente del siglo XX» y falta saber la mitad del siglo). Cada pregunta lleva field (la clave exacta del campo) y pregunta, y debe citar lo que el texto sí dice y preguntar solo lo que falta, por ejemplo: «El texto dice "probablemente del siglo XX": ¿es de la primera o de la segunda mitad?». No preguntes algo que el texto ya responde, ni por campos sobre los que el texto no dice nada, no pidas datos personales y no afirmes hechos. Si no hay nada que preguntar, devuelve una lista vacía.
`
    : ""
}Si no hay datos que correspondan, devuelve {"items": []}. Responde solo con JSON: ${conPreguntas ? '{"items": [...], "preguntas": [...]}' : '{"items": [...]}'}.`;
  const respuesta = RespuestaLlm.parse(await ia.json(sistema, `Texto a analizar:\n"""${texto}"""`));

  const textoComparable = paraComparar(texto);
  const propuestas: Prop[] = [];
  for (const item of respuesta.items) {
    const campo = campos.find((c) => c.clave === item.field);
    const valorTexto = item.value.trim();
    if (!campo || !valorTexto || propuestas.some((p) => p.clave === campo.clave)) continue;
    const propuesta = await convertir(campo, valorTexto, opcionesDe(campo));
    if (!propuesta) continue;
    const actual = piezaId === null ? null : await valorActual(piezaId, campo, pieza.valores);
    if (soloVacios && actual?.trim()) continue; // EI-04: lo que ya tiene valor no se toca
    if (actual !== null && paraComparar(actual) === paraComparar(propuesta.mostrado)) continue; // ya registrado
    // Un término que la pieza ya tiene asignado tampoco se propone, aunque tenga otros además.
    if (piezaId !== null && campo.tipo === "termino" && Array.isArray(propuesta.valor) && propuesta.valor.length) {
      const { rowCount } = await pool.query(
        `select 1 from asignacion_termino where pieza_id = $1 and campo_id = $2 and termino_id = any($3::bigint[])`,
        [piezaId, campo.id, propuesta.valor],
      );
      if (rowCount === propuesta.valor.length) continue;
    }
    let confianza = Math.max(0, Math.min(1, item.confidence));
    // Si la frase de origen no está tal cual en el texto, el dato es menos seguro.
    if (item.source && !textoComparable.includes(paraComparar(item.source))) confianza *= 0.6;
    propuestas.push({
      clave: campo.clave,
      etiqueta: campo.etiqueta,
      ...propuesta,
      actual,
      confianza: Math.round(confianza * 100) / 100,
      fuente: item.source,
    });
  }
  // Preguntas pertinentes (EI-06): solo de campos destino (vacíos y visibles), sin repetir campo, cortas y con texto.
  const preguntas: { clave: string; etiqueta: string; pregunta: string }[] = [];
  if (conPreguntas)
    for (const q of respuesta.preguntas) {
      const campo = campos.find((c) => c.clave === q.field);
      const enunciado = q.pregunta.trim();
      if (
        !campo ||
        !enunciado ||
        enunciado.length > MAX_LARGO_PREGUNTA ||
        preguntas.some((p) => p.clave === campo.clave)
      )
        continue;
      // Pertinente a lo escrito: la pregunta tiene que citar, entre comillas, una frase que esté de verdad en el texto.
      const citas = [...enunciado.matchAll(/["«“]([^"»”]{3,})["»”]/g)].map((m) => paraComparar(m[1]!));
      if (!citas.some((c) => textoComparable.includes(c))) continue;
      preguntas.push({ clave: campo.clave, etiqueta: campo.etiqueta, pregunta: enunciado });
      if (preguntas.length === MAX_PREGUNTAS) break;
    }
  return { motor: ia.nombre, propuestas: propuestas.sort((a, b) => b.confianza - a.confianza), preguntas };
}

// ---------------------------------------------------------------- normalización asistida (EI-07)

/** Cuántos términos del tesauro se le muestran al modelo como máximo (en orden alfabético). */
const MAX_TERMINOS_NORMALIZACION = 1000;

/** Un valor se manda en una sola línea del prompt: sin saltos de línea ni espacios repetidos. */
const enUnaLinea = (v: string) => v.replace(/\s+/g, " ").trim();

const RespuestaNormalizacion = z.object({
  items: z
    .array(
      z.object({
        valor: z.string(),
        terminoId: z
          .union([z.number(), z.string(), z.null()])
          .transform((v) => (v === null ? null : Number(v)))
          .catch(null),
        confianza: z.coerce.number().catch(0.5),
        motivo: z.string().catch(""),
      }),
    )
    .catch([]),
});

/**
 * Propone, para cada valor histórico sin coincidencia exacta, el término del tesauro que dice lo mismo (EI-07, RF-21).
 * Solo términos activos que ya existen, con sus sinónimos: nunca crea uno ni elige «el más parecido». Nada se aplica
 * aquí: la SPA muestra la propuesta y quien normaliza la acepta con la normalización de siempre, que valida y audita.
 */
export async function sugerirTerminos(campoId: number, valores: string[], principal: Principal) {
  const ia = proveedor();
  const { rows: campos } = await pool.query<{ clave: string; tesauroId: number }>(
    `select clave, tesauro_id::int as "tesauroId" from campo_ficha
      where id = $1 and activo and tipo = 'termino' and tesauro_id is not null`,
    [campoId],
  );
  const campo = campos[0];
  if (!campo || principal.ocultos.has(campo.clave)) throw new ErrorDeNegocio(404, "El campo no existe");
  const { rows: terminos } = await pool.query<{ id: number; etiqueta: string; sinonimos: string[] }>(
    `select t.id::int, t.etiqueta,
            coalesce(array_agg(s.etiqueta) filter (where s.etiqueta is not null), '{}') as sinonimos
       from termino t left join sinonimo s on s.termino_id = t.id
      where t.tesauro_id = $1 and t.activo group by t.id order by t.etiqueta limit $2`,
    [campo.tesauroId, MAX_TERMINOS_NORMALIZACION + 1],
  );
  const truncado = terminos.length > MAX_TERMINOS_NORMALIZACION;
  if (truncado) terminos.length = MAX_TERMINOS_NORMALIZACION;
  const pedidos = [...new Set(valores.map(enUnaLinea))];
  const lista = terminos
    .map((t) => `- ${t.id}: ${t.etiqueta}${t.sinonimos.length ? ` (también: ${t.sinonimos.join(", ")})` : ""}`)
    .join("\n");
  const sistema = `Eres un asistente de catalogación del Museo de Artes y Tradiciones Populares (Perú).
Te doy valores históricos escritos a mano y la lista de términos de un tesauro. Para cada valor, indica el término que dice LO MISMO con otras palabras (singular o plural, mayúsculas, tildes, error de escritura o sinónimo). Si ningún término dice lo mismo, devuelve terminoId null: no elijas el más parecido, ni uno más general ni uno más específico.
Para cada valor devuelve: valor (tal cual), terminoId (el id del término o null), confianza (de 0 a 1) y motivo (una frase corta).
Términos:
${lista}
Responde solo con JSON: {"items": [{"valor": "", "terminoId": null, "confianza": 0, "motivo": ""}]}.`;
  const respuesta = RespuestaNormalizacion.parse(
    await ia.json(sistema, `Valores:\n${pedidos.map((v) => `- ${v}`).join("\n")}`),
  );
  const porValor = new Map(respuesta.items.map((i) => [i.valor, i]));
  return {
    motor: ia.nombre,
    truncado,
    items: pedidos.map((valor) => {
      const i = porValor.get(valor);
      const t = i?.terminoId == null ? undefined : terminos.find((x) => x.id === i.terminoId);
      return {
        valor,
        termino: t ? { id: t.id, etiqueta: t.etiqueta } : null,
        confianza: t && i ? Math.round(Math.max(0, Math.min(1, i.confianza)) * 100) / 100 : 0,
        motivo: t && i ? i.motivo.trim().slice(0, 160) : "",
      };
    }),
  };
}

/** Lo máximo que se manda al modelo desde la ficha (EI-04). El mínimo está en el esquema compartido. */
const MAXIMO_TEXTO = MAXIMO_TEXTO_SUGERENCIAS;

/**
 * Propone valores para los campos vacíos a partir de lo que la pieza ya tiene escrito (EI-04), sin que nadie pegue nada.
 * La fuente son los campos de texto largo de la ficha que el rol ve (descripción, observaciones…): nunca los datos de
 * origen ni las condiciones de uso (RNF-18), ni un campo que algún rol oculta (RF-57). Con poco texto no llama al modelo.
 */
export async function sugerirDesdeLaFicha(piezaId: number, principal: Principal) {
  const ia = proveedor();
  const { rows: piezas } = await pool.query<{ valores: Record<string, unknown> }>(
    `select valores from pieza where id = $1 and baja_en is null`,
    [piezaId],
  );
  const pieza = piezas[0];
  if (!pieza) throw new ErrorDeNegocio(404, "La pieza no existe");
  const { rows: fuentes } = await pool.query<{ clave: string; etiqueta: string }>(
    `select clave, etiqueta from campo_ficha
      where activo and tipo = 'texto_largo' and not clave = any($1::text[]) order by orden, id`,
    [[...principal.ocultos]],
  );
  const texto = fuentes
    .map((f) => ({ etiqueta: f.etiqueta, valor: String(pieza.valores[f.clave] ?? "").trim() }))
    .filter((f) => f.valor)
    .map((f) => `${f.etiqueta}: ${f.valor}`)
    .join("\n")
    .slice(0, MAXIMO_TEXTO);
  if (texto.length < MINIMO_TEXTO_SUGERENCIAS) return { motor: ia.nombre, propuestas: [] };
  const { motor, propuestas } = await extraer(piezaId, texto, principal, { soloVacios: true });
  return { motor, propuestas }; // la respuesta de EI-04 no cambia: sin preguntas
}

/**
 * Completa la ficha desde lo que se acaba de escribir (EI-06), al registrar o al editar, con el texto tal como está en el
 * formulario (guardado o no). `vacios` son los campos que están vacíos **en el formulario**: solo para esos se propone y
 * se pregunta. Con poco texto no llama al modelo. Nada se guarda: la persona revisa y guarda con el botón de siempre.
 */
export async function completarFicha(texto: string, vacios: string[], principal: Principal) {
  const ia = proveedor();
  const fuente = texto.trim().slice(0, MAXIMO_TEXTO);
  if (fuente.length < MINIMO_TEXTO_SUGERENCIAS || !vacios.length)
    return { motor: ia.nombre, propuestas: [], preguntas: [] };
  return extraer(null, fuente, principal, { soloVacios: true, claves: vacios, conPreguntas: true });
}

/** El valor que propone el LLM, listo para la ficha según el tipo del campo. Null si no sirve. */
async function convertir(
  campo: CampoExtraible,
  valor: string,
  opciones: { id: number; etiqueta: string }[],
): Promise<Pick<Prop, "valor" | "mostrado" | "aplicable" | "nota"> | null> {
  switch (campo.tipo) {
    case "diccionario": {
      const o = opciones.find((x) => paraComparar(x.etiqueta) === paraComparar(valor));
      return o ? { valor: o.id, mostrado: o.etiqueta, aplicable: true, nota: null } : null;
    }
    case "termino": {
      // Por el término preferido o por un sinónimo (RF-19).
      const { rows } = await pool.query<{ id: number; etiqueta: string }>(
        `select t.id::int, t.etiqueta from termino t
          where t.tesauro_id = $1 and t.activo
            and (lower(public.matp_unaccent(t.etiqueta)) = lower(public.matp_unaccent($2))
                 or exists (select 1 from sinonimo s where s.termino_id = t.id
                             and lower(public.matp_unaccent(s.etiqueta)) = lower(public.matp_unaccent($2))))
          limit 1`,
        [campo.tesauroId, valor],
      );
      const t = rows[0];
      return t
        ? { valor: [t.id], mostrado: t.etiqueta, aplicable: true, nota: null }
        : {
            valor: [],
            mostrado: valor,
            aplicable: false,
            nota: "No hay un término equivalente en el tesauro: créalo o elige uno parecido.",
          };
    }
    case "numero": {
      const n = Number(valor.replace(",", "."));
      return Number.isFinite(n) ? { valor: n, mostrado: String(n), aplicable: true, nota: null } : null;
    }
    case "fecha":
      return /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(valor))
        ? { valor, mostrado: valor, aplicable: true, nota: null }
        : null;
    case "si_no": {
      const s = paraComparar(valor);
      if (s === "si" || s === "no")
        return { valor: s === "si", mostrado: s === "si" ? "Sí" : "No", aplicable: true, nota: null };
      return null;
    }
    default:
      return {
        valor: valor.slice(0, campo.tipo === "texto_largo" ? 20_000 : 1000),
        mostrado: valor,
        aplicable: true,
        nota: null,
      };
  }
}

/** Lo que la pieza ya tiene en el campo, como se lee. */
async function valorActual(piezaId: number, campo: CampoExtraible, valores: Record<string, unknown>) {
  if (campo.tipo === "termino") {
    const { rows } = await pool.query<{ texto: string | null }>(
      `select string_agg(coalesce(t.etiqueta, a.valor_original), ', ' order by a.id) as texto
         from asignacion_termino a left join termino t on t.id = a.termino_id
        where a.pieza_id = $1 and a.campo_id = $2`,
      [piezaId, campo.id],
    );
    return rows[0]?.texto ?? null;
  }
  const v = valores[campo.clave];
  if (v === undefined || v === null) return null;
  if (campo.tipo === "diccionario") {
    const { rows } = await pool.query<{ etiqueta: string }>(`select etiqueta from valor_diccionario where id = $1`, [
      v,
    ]);
    return rows[0]?.etiqueta ?? null;
  }
  if (campo.tipo === "si_no") return v ? "Sí" : "No";
  return String(v);
}
