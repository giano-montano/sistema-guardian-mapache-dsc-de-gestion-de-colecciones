// Adaptador de estáticos (D-24): sirve la SPA (web/dist) desde la misma app, en el mismo origen que la API.
// Lo usan la AWS académica (lambda.ts, A-01) y el plan B en Render (node.ts). En Vercel los sirve la plataforma.
//
// Los archivos se leen una vez al iniciar la instancia y se guardan comprimidos en memoria. Los que llevan hash
// en el nombre (assets/) se cachean para siempre; index.html se revalida en cada visita. Toda ruta GET que no es
// de la API ni un archivo devuelve index.html, porque el enrutamiento es del cliente (D-15).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { gzipSync } from "node:zlib";
import type { MiddlewareHandler } from "hono";

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

interface Archivo {
  gz: Uint8Array<ArrayBuffer>;
  tipo: string;
  inmutable: boolean;
}

function leerCarpeta(raiz: string): Map<string, Archivo> {
  const archivos = new Map<string, Archivo>();
  const recorrer = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) recorrer(ruta);
      else {
        const url = "/" + relative(raiz, ruta).split(sep).join("/");
        archivos.set(url, {
          gz: new Uint8Array(gzipSync(readFileSync(ruta))),
          tipo: TIPOS[extname(e.name)] ?? "application/octet-stream",
          inmutable: url.startsWith("/assets/"),
        });
      }
    }
  };
  recorrer(raiz);
  return archivos;
}

export function servirSpa(carpeta: string): MiddlewareHandler {
  if (!existsSync(join(carpeta, "index.html"))) throw new Error(`No está la SPA compilada en ${carpeta}`);
  const archivos = leerCarpeta(carpeta);
  const indice = archivos.get("/index.html")!;
  return async (c, next) => {
    if ((c.req.method !== "GET" && c.req.method !== "HEAD") || c.req.path.startsWith("/api/")) return next();
    const archivo = archivos.get(c.req.path) ?? (c.req.path.startsWith("/assets/") ? undefined : indice);
    if (!archivo) return next();
    c.header("content-type", archivo.tipo);
    c.header("content-encoding", "gzip");
    c.header("vary", "accept-encoding");
    c.header("cache-control", archivo.inmutable ? "public, max-age=31536000, immutable" : "no-cache");
    return c.body(archivo.gz);
  };
}
