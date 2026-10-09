// Runner de migraciones en SQL plano + tablas de BetterAuth.
// Usa DATABASE_URL_DIRECT (las migraciones no deben pasar por el pooler en modo transacción).
// Uso: npm run migrate -w api
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { getMigrations } from "better-auth/db/migration";
import { config } from "../config.js";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");
const client = new pg.Client({ connectionString: config.databaseUrlDirect });
await client.connect();
await client.query(`create table if not exists lab_migration (name text primary key, applied_at timestamptz not null default now(), skipped boolean not null default false)`);
const { rows } = await client.query<{ name: string }>(`select name from lab_migration`);
const done = new Set(rows.map((r) => r.name));

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) continue;
  const sql = fs.readFileSync(path.join(dir, file), "utf8");
  const optional = sql.includes("-- @optional");
  try {
    await client.query("begin");
    await client.query(sql);
    await client.query(`insert into lab_migration (name) values ($1)`, [file]);
    await client.query("commit");
    console.log(`✓ ${file}`);
  } catch (e) {
    await client.query("rollback");
    if (!optional) throw e;
    await client.query(`insert into lab_migration (name, skipped) values ($1, true)`, [file]);
    console.log(`… ${file} omitida (opcional): ${(e as Error).message}`);
  }
}
await client.end();

// Tablas de BetterAuth (user, session, account, verification) y el campo adicional "role".
const { auth } = await import("../auth.js");
const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
if (toBeCreated.length || toBeAdded.length) {
  await runMigrations();
  console.log(`✓ better-auth: ${toBeCreated.map((t) => t.table).join(", ") || "-"} ${toBeAdded.length ? `(+${toBeAdded.length} columnas)` : ""}`);
} else console.log("✓ better-auth al día");
const { pool } = await import("../lib/db.js");
await pool.end();
