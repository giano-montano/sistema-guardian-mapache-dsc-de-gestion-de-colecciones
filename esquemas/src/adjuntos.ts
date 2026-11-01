// Componente `adjuntos`: fotografías (RF-10) y documentos (RF-11) de una pieza y el logo de la institución (RF-59).
// Ningún archivo pasa por la API (A-03): la API firma una URL de subida, el navegador sube directo al bucket y después
// confirma la subida para que la API registre la referencia.
import { z } from "zod";

export const CLASES_ADJUNTO = ["foto", "documento"] as const;
/** Tipos admitidos por clase (RNF-12). Las fotos se ven en el navegador; los documentos se descargan. */
export const TIPOS_ADJUNTO = {
  foto: ["image/jpeg", "image/png", "image/webp"],
  documento: ["application/pdf", "image/jpeg", "image/png"],
} as const satisfies Record<(typeof CLASES_ADJUNTO)[number], readonly string[]>;
/** Sin SVG: los reportes en PDF incrustan el logo como imagen (RF-59). */
export const TIPOS_LOGO = ["image/png", "image/jpeg", "image/webp"] as const;

const bytes = z.number("Falta el tamaño del archivo").int().positive("El archivo está vacío");
const nombreArchivo = z.string().trim().min(1).max(255);
const idDiccionario = z.number().int().positive().nullable();

export const SubidaPedida = z
  .object({
    clase: z.enum(CLASES_ADJUNTO),
    tipoContenido: z.string().min(1),
    bytes,
    /** Solo fotos: el tamaño de la miniatura WebP que generó el navegador, para firmar también su subida. */
    bytesMiniatura: bytes.optional(),
  })
  .refine((s) => (TIPOS_ADJUNTO[s.clase] as readonly string[]).includes(s.tipoContenido), {
    message: "Ese tipo de archivo no se admite",
    path: ["tipoContenido"],
  })
  .refine((s) => s.clase === "foto" || s.bytesMiniatura === undefined, {
    message: "Solo las fotos llevan miniatura",
    path: ["bytesMiniatura"],
  });

/** Una URL de subida: el navegador hace PUT con esas cabeceras exactas, o el bucket la rechaza. */
export const UrlDeSubida = z.object({
  clave: z.string(),
  url: z.string(),
  cabeceras: z.record(z.string(), z.string()),
});

export const SubidaFirmada = UrlDeSubida.extend({ miniatura: UrlDeSubida.nullable() });

export const AdjuntoNuevo = z
  .object({
    clase: z.enum(CLASES_ADJUNTO),
    /** La clave que devolvió la subida: la API verifica que sea de esta pieza. */
    clave: z.string().min(1).max(300),
    conMiniatura: z.boolean().default(false),
    nombreArchivo,
    tipoContenido: z.string().min(1),
    bytes,
    tipoId: idDiccionario.default(null),
    /** Solo documentos (AAAA-MM-DD). */
    fecha: z.iso.date("Escribe una fecha válida").nullable().default(null),
    descripcion: z.string().trim().max(2000).default(""),
  })
  .refine((a) => a.clase === "documento" || a.fecha === null, {
    message: "Solo los documentos llevan fecha",
    path: ["fecha"],
  });

export const AdjuntoCambios = z
  .object({
    tipoId: idDiccionario,
    fecha: z.iso.date("Escribe una fecha válida").nullable(),
    descripcion: z.string().trim().max(2000),
  })
  .partial()
  .refine((c) => Object.values(c).some((v) => v !== undefined), "No hay cambios");

export const OrdenFotos = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) });

export const Retiro = z.object({ motivo: z.string().trim().min(3, "Escribe el motivo").max(1000) });

export const Adjunto = z.object({
  id: z.number(),
  clase: z.enum(CLASES_ADJUNTO),
  nombreArchivo: z.string(),
  tipoContenido: z.string(),
  bytes: z.number(),
  tipoId: z.number().nullable(),
  tipo: z.string().nullable(),
  fecha: z.string().nullable(),
  descripcion: z.string().nullable(),
  orden: z.number(),
  principal: z.boolean(),
  subidoPor: z.string(),
  subidoEn: z.string(),
  /** URL prefirmada de corta vida (A-03). Los documentos se descargan con su nombre original. */
  url: z.string(),
  urlMiniatura: z.string().nullable(),
});

export const AdjuntosDePieza = z.object({
  /** Segundos que valen las URL: pasado ese tiempo, la SPA vuelve a pedirlas. */
  vigencia: z.number(),
  fotos: z.array(Adjunto),
  documentos: z.array(Adjunto),
});

export const RutaAdjunto = z.object({
  id: z.coerce.number().int().positive(),
  adjuntoId: z.coerce.number().int().positive(),
});

// ---------------------------------------------------------------- logo de la institución (RF-59)

export const SubidaLogo = z.object({ tipoContenido: z.enum(TIPOS_LOGO, "Ese tipo de imagen no se admite"), bytes });
export const LogoNuevo = z.object({ clave: z.string().min(1).max(300) });
export const Logo = z.object({ url: z.string().nullable() });
