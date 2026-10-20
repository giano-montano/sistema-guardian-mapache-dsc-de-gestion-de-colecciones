// Antes de las pruebas: crea la BD de pruebas si no existe, la vacía y aplica todas las migraciones.
import pg from "pg";
import { aplicarMigraciones } from "../src/compartido/migraciones";

export default async function prepararBd() {
  const url = process.env.DATABASE_URL_TEST ?? "postgresql://matp:matp@localhost:5433/matp_test";
  const nombre = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(nombre)) throw new Error(`La BD de pruebas debe terminar en _test: ${nombre}`);

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const cliente = new pg.Client({ connectionString: admin.toString() });
  try {
    await cliente.connect();
  } catch (e) {
    throw new Error(`No hay Postgres en ${admin.host}. ¿Corriste «pnpm db:up»? (${(e as Error).message})`, {
      cause: e,
    });
  }
  const { rowCount } = await cliente.query(`select 1 from pg_database where datname = $1`, [nombre]);
  if (!rowCount) await cliente.query(`create database ${nombre}`);
  await cliente.end();

  const bd = new pg.Client({ connectionString: url });
  await bd.connect();
  await bd.query(`drop schema public cascade; create schema public`);
  await bd.end();
  await aplicarMigraciones(url, () => {});
}
