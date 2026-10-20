// Migraciones en SQL plano (api/migrations/NNNN_nombre.sql), en orden y cada una en su transacción.
// Una migración aplicada no se edita: los cambios van en una nueva. La que falla no queda registrada (se revierte su
// transacción), así que vuelve a correr primero en el próximo intento. Las usan la CLI `migrar` y las pruebas.
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

const carpeta = new URL("../../migrations/", import.meta.url);

export async function aplicarMigraciones(conexion: string | pg.ClientConfig, log: (msg: string) => void = console.log) {
  const cliente = new pg.Client(conexion);
  await cliente.connect();
  try {
    await cliente.query(
      `create table if not exists migracion (nombre text primary key, aplicada_en timestamptz not null default now())`,
    );
    const { rows } = await cliente.query<{ nombre: string }>(`select nombre from migracion`);
    const hechas = new Set(rows.map((r) => r.nombre));
    const pendientes = readdirSync(carpeta)
      .filter((f) => f.endsWith(".sql") && !hechas.has(f))
      .sort();
    for (const archivo of pendientes) {
      await cliente.query("begin");
      try {
        await cliente.query(readFileSync(new URL(archivo, carpeta), "utf8"));
        await cliente.query(`insert into migracion (nombre) values ($1)`, [archivo]);
        await cliente.query("commit");
        log(`✓ ${archivo}`);
      } catch (e) {
        await cliente.query("rollback");
        throw new Error(`${archivo}: ${(e as Error).message}`, { cause: e });
      }
    }
    if (!pendientes.length) log("Migraciones al día");
  } finally {
    await cliente.end();
  }
}
