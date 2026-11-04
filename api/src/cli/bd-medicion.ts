// Una BD aparte para las mediciones de rendimiento (medir-consulta, medir-importacion): se crea si no existe, se vacía
// y se migra. Solo contra un Postgres local, porque borra el esquema de esa BD.
import pg from "pg";
import { aplicarMigraciones } from "../compartido/migraciones";

/** Devuelve la URL de la BD `nombre`, lista y vacía, en el mismo servidor que DATABASE_URL. */
export async function bdDeMedicion(nombre: string, script: string) {
  const base = new URL(process.env.DATABASE_URL ?? "postgresql://matp:matp@localhost:5433/matp");
  if (!["localhost", "127.0.0.1"].includes(base.hostname))
    throw new Error(`${script} solo corre contra una BD local, no ${base.hostname}`);
  const url = new URL(base);
  url.pathname = `/${nombre}`;
  const admin = new URL(base);
  admin.pathname = "/postgres";
  const cliente = new pg.Client({ connectionString: admin.toString() });
  await cliente.connect();
  const { rowCount } = await cliente.query(`select 1 from pg_database where datname = $1`, [nombre]);
  if (!rowCount) await cliente.query(`create database ${pg.escapeIdentifier(nombre)}`);
  await cliente.end();
  const bd = new pg.Client({ connectionString: url.toString() });
  await bd.connect();
  await bd.query(`drop schema public cascade; create schema public`);
  await bd.end();
  await aplicarMigraciones(url.toString(), () => {});
  return url.toString();
}
