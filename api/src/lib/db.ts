// Pool de Postgres instrumentado: tiempo por consulta y bytes leídos/escritos en el socket.
//
// Los bytes se toman de socket.bytesRead/bytesWritten antes y después de cada consulta en el
// mismo cliente. Con TLS es una aproximación del tráfico real (incluye el overhead de TLS);
// la cifra oficial de egress sale de la API del proveedor (bench/neon-usage.ts) y se cruza con esta.
import pg from "pg";
import type { PoolClient, QueryResultRow } from "pg";
import { als, addSegment, totals } from "./metrics.js";
import { config } from "../config.js";

// Fechas y bigint como texto: el lab no necesita conversión y así no hay sorpresas de zona horaria.
pg.types.setTypeParser(20, (v) => Number(v));

export function makePool(url = config.databaseUrl, max = config.dbPoolMax) {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 20_000,
    statement_timeout: config.dbStatementTimeoutMs,
    application_name: `lab-${config.runtime}`,
  });
  pool.on("error", (e) => console.error(JSON.stringify({ level: "error", msg: "pg pool error", err: e.message })));
  return pool;
}

export const pool = makePool();

type Queryable = pg.Pool | PoolClient;

function socketOf(client: unknown): { bytesRead: number; bytesWritten: number } | undefined {
  return (client as { connection?: { stream?: { bytesRead: number; bytesWritten: number } } }).connection?.stream;
}

/**
 * Consulta instrumentada. `name` activa un prepared statement con nombre solo si
 * DB_NAMED_STATEMENTS=1 (es lo que se prueba contra el pooler en modo transacción).
 */
export async function q<R extends QueryResultRow = QueryResultRow>(
  db: Queryable,
  text: string,
  params: unknown[] = [],
  name?: string,
): Promise<pg.QueryResult<R>> {
  // Obtener cliente del pool se mide aparte: con la BD escalada a cero aquí aparece el arranque en frío.
  let client: PoolClient;
  if (db instanceof pg.Pool) {
    const c0 = performance.now();
    client = await db.connect();
    addSegment("dbconn", performance.now() - c0);
  } else client = db;
  const sock = socketOf(client);
  const rx0 = sock?.bytesRead ?? 0;
  const tx0 = sock?.bytesWritten ?? 0;
  const t0 = performance.now();
  try {
    const cfg = config.dbNamedStatements && name ? { name, text, values: params } : { text, values: params };
    return await client.query<R>(cfg);
  } finally {
    const ms = performance.now() - t0;
    const rx = (sock?.bytesRead ?? 0) - rx0;
    const tx = (sock?.bytesWritten ?? 0) - tx0;
    totals.dbRx += rx;
    totals.dbTx += tx;
    totals.dbQueries += 1;
    const ctx = als.getStore();
    if (ctx) {
      ctx.dbRx += rx;
      ctx.dbTx += tx;
      ctx.dbQueries += 1;
    }
    addSegment("db", ms);
    if (db instanceof pg.Pool) client.release();
  }
}

/** Transacción con un cliente dedicado. Si fn lanza, ROLLBACK; nada queda a medias (RNF-19). */
export async function tx<T>(db: pg.Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c0 = performance.now();
  const c = await db.connect();
  addSegment("dbconn", performance.now() - c0);
  try {
    await q(c, "begin");
    const out = await fn(c);
    await q(c, "commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
