// Componente `ia`: los proveedores externos (A-06). Groq para el LLM que extrae datos de un texto (RIA-01) y Workers AI
// para los embeddings con bge-m3 (D-02, RIA-02). La API nunca corre un modelo propio: solo llama a un servicio.
//
// Si un proveedor falla, se reintenta con un límite y después se responde 503: la IA está fuera del núcleo y su falla
// no afecta a nada más (RNF-16, guía §4). `simulado` no sale a la red: es para desarrollar y para las pruebas.
import { config } from "../config";
import { paraComparar } from "../compartido/normalizar";
import { ErrorDeNegocio } from "../http/errores";

export const DIMENSION = 1024;

export interface Proveedor {
  nombre: string;
  modeloEmbeddings: string;
  /** Un vector de 1024 dimensiones por texto. */
  embeddings(textos: string[]): Promise<number[][]>;
  /** La respuesta del LLM como JSON (un objeto). */
  json(sistema: string, usuario: string): Promise<unknown>;
}

/**
 * El proveedor configurado. Sin la IA habilitada, 503: el resto del sistema sigue igual. `hasta` es el momento en que
 * todas las llamadas, con sus reintentos, tienen que haber terminado: la respuesta no puede pasar el tope de la
 * plataforma (29 s en API Gateway).
 */
export function proveedor(hasta = Date.now() + config.ia().limite): Proveedor {
  const c = config.ia();
  if (!c.habilitada) throw new ErrorDeNegocio(503, "La IA no está habilitada en este sistema");
  return c.proveedor === "simulado" ? simulado() : externo(c, hasta);
}

const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

const SIN_RESPUESTA = "El servicio de IA no respondió: intenta más tarde";

/** POST con tiempo límite y reintentos ante fallas de red, 429 o 5xx (guía §4), sin pasar de `hasta`. */
async function llamar(
  url: string,
  cabeceras: Record<string, string>,
  cuerpo: unknown,
  espera: number,
  reintentos: number,
  hasta: number,
) {
  for (let intento = 0; ; intento++) {
    const queda = hasta - Date.now();
    if (queda < 1000) throw new ErrorDeNegocio(503, SIN_RESPUESTA);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...cabeceras },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(Math.min(espera, queda)),
      });
      if (res.ok) return (await res.json()) as unknown;
      const reintentable = res.status === 429 || res.status >= 500;
      if (!reintentable || intento >= reintentos)
        throw new ErrorDeNegocio(503, `El servicio de IA respondió HTTP ${res.status}: intenta más tarde`);
    } catch (e) {
      if (e instanceof ErrorDeNegocio) throw e;
      if (intento >= reintentos) throw new ErrorDeNegocio(503, SIN_RESPUESTA);
    }
    await esperar(500 * 2 ** intento);
  }
}

function externo(c: ReturnType<typeof config.ia>, hasta: number): Proveedor {
  return {
    nombre: `groq:${c.groqModelo}`,
    modeloEmbeddings: c.modeloEmbeddings,
    async embeddings(textos) {
      const r = (await llamar(
        `https://api.cloudflare.com/client/v4/accounts/${c.cloudflareCuenta}/ai/run/${c.modeloEmbeddings}`,
        { authorization: `Bearer ${c.cloudflareToken}` },
        { text: textos },
        c.espera,
        c.reintentos,
        hasta,
      )) as { result?: { data?: number[][] } };
      const datos = r.result?.data;
      if (!Array.isArray(datos) || datos.length !== textos.length || datos.some((v) => v.length !== DIMENSION))
        throw new ErrorDeNegocio(503, "Workers AI devolvió una respuesta inesperada");
      return datos;
    },
    async json(sistema, usuario) {
      const r = (await llamar(
        "https://api.groq.com/openai/v1/chat/completions",
        { authorization: `Bearer ${c.groqClave}` },
        {
          model: c.groqModelo,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: sistema },
            { role: "user", content: usuario },
          ],
        },
        c.espera,
        c.reintentos,
        hasta,
      )) as { choices?: { message?: { content?: string } }[] };
      try {
        return JSON.parse(r.choices?.[0]?.message?.content ?? "{}") as unknown;
      } catch {
        throw new ErrorDeNegocio(503, "El modelo de lenguaje devolvió una respuesta que no es JSON");
      }
    },
  };
}

/**
 * Sin red: embeddings por hashing de palabras (textos con palabras en común quedan cerca) y un «LLM» que busca líneas
 * «Etiqueta: valor» de los campos que le pasan. Determinista, para probar el flujo sin cuota ni datos afuera.
 */
function simulado(): Proveedor {
  const vector = (texto: string) => {
    const v = new Array<number>(DIMENSION).fill(0);
    for (const palabra of paraComparar(texto)
      .split(/[^a-z0-9ñ]+/)
      .filter((p) => p.length > 2)) {
      let h = 0;
      for (const ch of palabra) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      v[h % DIMENSION]! += 1;
    }
    const norma = Math.hypot(...v) || 1;
    return v.map((x) => x / norma);
  };
  return {
    nombre: "simulado",
    modeloEmbeddings: "simulado",
    embeddings: async (textos) => textos.map(vector),
    async json(sistema, usuario) {
      // Normalización (EI-07): un valor coincide con un término si uno contiene al otro (sin tildes ni mayúsculas).
      if (sistema.includes('"terminoId"')) {
        const terminos = [...sistema.matchAll(/^- (\d+): ([^\n(]+?)(?: \(también: ([^)\n]*)\))?$/gm)].map((m) => ({
          id: Number(m[1]),
          nombres: [m[2]!, ...(m[3]?.split(", ") ?? [])].map(paraComparar),
        }));
        const items = [...usuario.matchAll(/^- (.+)$/gm)].map((m) => {
          const valor = m[1]!;
          const v = paraComparar(valor);
          const t = terminos.find((x) =>
            x.nombres.some((n) => n.length >= 4 && v.length >= 4 && (v.includes(n) || n.includes(v))),
          );
          return {
            valor,
            terminoId: t?.id ?? null,
            confianza: t ? 0.9 : 0,
            motivo: t ? "Coincide con un término" : "",
          };
        });
        return { items };
      }
      const campos = [...sistema.matchAll(/^- "([a-z0-9_]+)": ([^.\n]+)\./gm)].map((m) => ({
        clave: m[1]!,
        etiqueta: m[2]!,
      }));
      const items = campos.flatMap(({ clave, etiqueta }) => {
        const m = new RegExp(`${etiqueta.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*([^\\n.;"]+)`, "i").exec(
          usuario,
        );
        return m ? [{ field: clave, value: m[1]!.trim(), confidence: 0.9, source: m[0] }] : [];
      });
      // Preguntas (EI-06), solo si el prompt las pide: una por cada campo que el texto marca como «Etiqueta?».
      const preguntas = sistema.includes('"preguntas"')
        ? campos
            .filter(({ etiqueta }) =>
              new RegExp(`${etiqueta.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\?`, "i").test(usuario),
            )
            .map(({ clave, etiqueta }) => ({
              field: clave,
              pregunta: `El texto dice "${etiqueta}?": ¿cuál es ${etiqueta.toLowerCase()}?`,
            }))
        : [];
      return { items, preguntas };
    },
  };
}
