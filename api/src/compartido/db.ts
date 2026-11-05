// Acceso a PostgreSQL. Reglas que vienen de la gratuita y valen en todos los entornos (D-24):
// - nada de `SET` de sesión, LISTEN/NOTIFY ni locks consultivos de sesión: el pooler de Neon trabaja en modo
//   transacción. Si hace falta, `SET LOCAL` dentro de la transacción;
// - el pool suelta pronto las conexiones ociosas, para que Neon pueda escalar a cero.
import { readFileSync } from "node:fs";
import pg from "pg";
import { config } from "../config";

// bigint (int8) como number: los ids no se acercan a 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

/**
 * Conexión a la BD. Con un CA (RDS), el TLS es obligatorio y se verifica el certificado y el nombre del host, como
 * `sslmode=verify-full`. El CA va como opción y no en la URL, para que la ruta del archivo no tenga que escaparse.
 */
export const conexion: pg.ClientConfig = {
  connectionString: config.bd.url,
  ssl: config.bd.ca ? { ca: readFileSync(config.bd.ca, "utf8"), rejectUnauthorized: true } : undefined,
};

export const pool = new pg.Pool({
  ...conexion,
  max: config.bd.poolMax,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 30_000,
  application_name: "matp-api",
});
pool.on("error", (e) => console.error(JSON.stringify({ nivel: "error", msg: "pool de pg", err: e.message })));

/** Cliente dentro de una transacción. Las escrituras y su auditoría lo reciben, nunca el pool (D-17). */
export type Tx = pg.PoolClient;

/** Ejecuta `fn` en una transacción. Si lanza, se hace ROLLBACK y no queda nada a medias. */
export async function transaccion<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query("begin");
    const resultado = await fn(cliente);
    await cliente.query("commit");
    return resultado;
  } catch (e) {
    await cliente.query("rollback").catch(() => {});
    throw e;
  } finally {
    cliente.release();
  }
}

/** Código de error de PostgreSQL de una violación de unicidad. */
export const esViolacionDeUnicidad = (e: unknown): e is pg.DatabaseError =>
  e instanceof pg.DatabaseError && e.code === "23505";

/** Código de error de PostgreSQL de una violación de llave foránea: lo que se quiere borrar todavía se usa. */
export const esViolacionDeReferencia = (e: unknown): e is pg.DatabaseError =>
  e instanceof pg.DatabaseError && e.code === "23503";
