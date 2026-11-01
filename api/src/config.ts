// Toda la variación entre plataformas (local, AWS académica, gratuita) entra por variables de entorno (D-24).
// En local no hace falta ninguna: los valores por defecto apuntan al Postgres de docker-compose.
// En la Lambda, los secretos los copia lambda.ts desde SSM antes de importar este módulo.
const env = process.env;

const enLaNube = Boolean(env.AWS_LAMBDA_FUNCTION_NAME || env.VERCEL || env.RENDER);
const num = (v: string | undefined, porDefecto: number) => (v ? Number(v) : porDefecto);

/**
 * En la AWS académica la URL se arma con las piezas que da Terraform (host) y SSM (contraseña), y el TLS se
 * verifica con el CA de RDS (DB_CA_PATH; ver db.ts). En la gratuita y en local llega DATABASE_URL completa.
 */
function urlBaseDeDatos(): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.DB_HOST) {
    const clave = encodeURIComponent(env.DB_PASSWORD ?? "");
    return `postgresql://${env.DB_USER ?? "matp"}:${clave}@${env.DB_HOST}:5432/${env.DB_NAME ?? "matp"}`;
  }
  return enLaNube ? "" : "postgresql://matp:matp@localhost:5433/matp";
}

export const config = {
  enLaNube,
  gitSha: env.GIT_SHA ?? "local",
  puerto: num(env.PORT, 8080),
  bd: {
    url: urlBaseDeDatos(),
    /** CA con el que se verifica el certificado del servidor (RDS, A-02). Sin él, manda lo que diga la URL. */
    ca: env.DATABASE_URL ? undefined : env.DB_CA_PATH,
    // Cada instancia de Lambda o de Vercel abre su propio pool: pocas conexiones por instancia (A-02).
    poolMax: num(env.DB_POOL_MAX, 5),
  },
  auth: {
    secreto: env.BETTER_AUTH_SECRET ?? (enLaNube ? "" : "solo-para-desarrollo-local-no-usar-en-la-nube"),
    // En local, la SPA se abre en el servidor de Vite, que reenvía /api a esta API: ese es el origen.
    url: env.BETTER_AUTH_URL ?? "http://localhost:5173",
  },
  /**
   * Bucket de medios (A-03, D-24): fotos, documentos y el logo. En AWS llega S3_BUCKET_MEDIA desde Terraform y las
   * credenciales temporales de la Lambda; en la gratuita, S3_ENDPOINT y las claves de B2; en local, el MinIO de
   * docker-compose. Sin bucket, las rutas de adjuntos responden 503 y el resto de la app funciona.
   */
  medios: {
    bucket: env.S3_BUCKET_MEDIA ?? (enLaNube ? "" : "matp-medios"),
    region: env.S3_REGION ?? env.AWS_REGION ?? "us-east-1",
    /** Vacío: el de S3 en la región (`https://s3.<región>.amazonaws.com`). */
    endpoint: env.S3_ENDPOINT ?? (enLaNube ? "" : "http://localhost:9000"),
    // Se leen al firmar, no al cargar: en la Lambda, las credenciales temporales vienen en el entorno.
    credenciales: () => ({
      accessKeyId: env.S3_ACCESS_KEY_ID ?? env.AWS_ACCESS_KEY_ID ?? (enLaNube ? "" : "matp"),
      secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? env.AWS_SECRET_ACCESS_KEY ?? (enLaNube ? "" : "matp-medios-local"),
      sessionToken: env.S3_SESSION_TOKEN ?? env.AWS_SESSION_TOKEN,
    }),
    /** Vigencia de las URL prefirmadas, en segundos: lectura corta (A-03) y subida con margen para archivos grandes. */
    vigenciaLectura: num(env.MEDIOS_VIGENCIA_LECTURA, 300),
    vigenciaSubida: num(env.MEDIOS_VIGENCIA_SUBIDA, 900),
    /** Tamaño máximo por archivo (RNF-12). La política definitiva depende de P-07: por eso es configurable. */
    maxBytes: num(env.MEDIOS_MAX_MB, 20) * 1_000_000,
  },
  // Tope de la gratuita (Vercel: 4,5 MB por request). Se aplica en todos los entornos para que un cuerpo
  // grande falle igual en AWS y en local (transicion-desde-aws.md, sección 3).
  maxBytesCuerpo: 4_500_000,
};

export function validarConfig() {
  if (!config.bd.url) throw new Error("Falta DATABASE_URL (o DB_HOST y DB_PASSWORD)");
  if (config.auth.secreto.length < 32) throw new Error("BETTER_AUTH_SECRET debe tener al menos 32 caracteres");
}
