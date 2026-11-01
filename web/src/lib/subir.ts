// Subida directa al bucket con una URL prefirmada (A-03): el archivo no pasa por la API. La miniatura de las fotos se
// genera aquí, en el navegador (guía §1: nada de CPU pesada en la API).

/** Sube el archivo con un PUT a la URL firmada, con las cabeceras exactas que firmó la API. */
export async function subirAlBucket(destino: { url: string; cabeceras: Record<string, string> }, archivo: Blob) {
  const res = await fetch(destino.url, { method: "PUT", headers: destino.cabeceras, body: archivo });
  if (!res.ok)
    throw new Error(`No se pudo subir el archivo al almacenamiento (HTTP ${res.status}). Vuelve a intentarlo`);
}

const LADO_MINIATURA = 480;

/** Miniatura WebP de una foto, con el lado mayor de 480 px. Null si el navegador no puede leer la imagen. */
export async function miniatura(foto: File): Promise<Blob | null> {
  try {
    const imagen = await createImageBitmap(foto);
    const escala = Math.min(1, LADO_MINIATURA / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    lienzo.getContext("2d")?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close();
    const blob = await new Promise<Blob | null>((resolver) => lienzo.toBlob(resolver, "image/webp", 0.8));
    // Un navegador sin WebP devuelve PNG: entonces no hay miniatura y se muestra la foto original.
    return blob?.type === "image/webp" ? blob : null;
  } catch {
    return null;
  }
}

export const tamanoLegible = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
