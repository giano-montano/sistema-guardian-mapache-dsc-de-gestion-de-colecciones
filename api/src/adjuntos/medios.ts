// Adaptador de acceso a medios (D-24, A-03): firma URL prefirmadas de S3 para que el navegador suba y lea directo en el
// bucket. Los bytes nunca pasan por la API. S3, B2 y el MinIO local usan la misma firma (SigV4) y direcciones
// path-style (`<endpoint>/<bucket>/<clave>`). En la gratuita, la lectura pasará por el Worker de medios: ese será otro
// adaptador con las mismas funciones.
//
// Solo firma: no hace requests al bucket. Por eso las pruebas corren sin bucket.
import { AwsClient } from "aws4fetch";
import { config } from "../config";
import { ErrorDeNegocio } from "../http/errores";

export const mediosConfigurados = () => {
  const { accessKeyId, secretAccessKey } = config.medios.credenciales();
  return Boolean(config.medios.bucket && accessKeyId && secretAccessKey);
};

function urlDeObjeto(clave: string) {
  const base = (config.medios.endpoint || `https://s3.${config.medios.region}.amazonaws.com`).replace(/\/+$/, "");
  return new URL(`${base}/${config.medios.bucket}/${clave.split("/").map(encodeURIComponent).join("/")}`);
}

/**
 * Un firmador para la duración de un request: un solo cliente, que guarda la clave SigV4 derivada para todas las URL
 * que firma (una ficha con muchas fotos firma muchas). No se guarda entre requests: en la Lambda, las credenciales
 * temporales pueden rotar, y la guía (§1) no admite estado de módulo.
 */
export function firmador() {
  if (!mediosConfigurados())
    throw new ErrorDeNegocio(503, "El almacenamiento de fotos y documentos no está configurado");
  const cliente = new AwsClient({ ...config.medios.credenciales(), service: "s3", region: config.medios.region });

  async function firmar(metodo: "GET" | "PUT", url: URL, vigencia: number, cabeceras: Record<string, string> = {}) {
    url.searchParams.set("X-Amz-Expires", String(vigencia));
    // allHeaders: las cabeceras quedan firmadas, y el bucket rechaza (403) un PUT con otro tipo u otro tamaño.
    const firmado = await cliente.sign(new Request(url, { method: metodo, headers: cabeceras }), {
      aws: { signQuery: true, allHeaders: true },
    });
    return firmado.url;
  }

  return {
    /** URL de subida, con el tipo y el tamaño exacto firmados. El navegador debe mandar `cabeceras` iguales. */
    async subida(clave: string, tipoContenido: string, bytes: number) {
      const cabeceras = { "content-type": tipoContenido, "content-length": String(bytes) };
      const url = await firmar("PUT", urlDeObjeto(clave), config.medios.vigenciaSubida, cabeceras);
      // content-length lo pone el navegador; si se lo pasáramos, el fetch lo rechazaría.
      return { clave, url, cabeceras: { "content-type": tipoContenido } };
    },
    /** URL de lectura de corta vida. Con `descargarComo`, el bucket responde con ese nombre para descargarlo. */
    async lectura(clave: string, descargarComo?: string) {
      const url = urlDeObjeto(clave);
      if (descargarComo)
        url.searchParams.set(
          "response-content-disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(descargarComo)}`,
        );
      return firmar("GET", url, config.medios.vigenciaLectura);
    },
  };
}
