// AWS académica (D-22, RNF-14): restauración COMPLETA de la BD con los backups automáticos de RDS.
//   ENV_FILE=.env.aws npx tsx infra/aws-academico/restaurar.ts
// 1. Toma los conteos de la BD de origen (no debe haber escrituras durante la prueba).
// 2. restore-db-instance-to-point-in-time con el último instante restaurable, en una instancia NUEVA.
// 3. Verifica en la restaurada: conteos iguales, búsqueda de texto (columna generada + índice) y que se
//    pueda escribir (las funciones del esquema siguen calificadas).
// 4. Borra la instancia restaurada. El tiempo hasta "available" es el RTO de referencia del procedimiento.
import { execFileSync } from "node:child_process";
import pg from "pg";
import { CsvWriter } from "../../bench/lib/csv.ts";
import { need } from "../../bench/lib/env.ts";
import { newRunId, origin } from "../../bench/lib/meta.ts";

const origen = need("AWS_DB_INSTANCE");
const destino = `${origen}-restaurada`;
const aws = (...a: string[]) => execFileSync("aws", [...a, "--region", "us-east-1", "--output", "json"], { encoding: "utf8" });
const conectar = async (host: string) => {
  const url = new URL(need("DATABASE_URL"));
  url.hostname = host;
  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  return c;
};
const CONTEOS = `select (select count(*) from piece)::int as pieces, (select count(*) from piece_identifier)::int as identifiers,
  (select count(*) from audit_log)::int as audit_rows, (select count(*) from "user")::int as users,
  (select count(*) from media_object)::int as media, (select count(*) from piece where search_tsv is null)::int as tsv_null`;

const src = JSON.parse(aws("rds", "describe-db-instances", "--db-instance-identifier", origen, "--query", "DBInstances[0]"));
const c0 = await conectar(src.Endpoint.Address);
const antes = (await c0.query(CONTEOS)).rows[0];
await c0.end();
console.log(`origen ${origen}: ${JSON.stringify(antes)} · último instante restaurable ${src.LatestRestorableTime}`);

const t0 = Date.now();
aws(
  "rds", "restore-db-instance-to-point-in-time",
  "--source-db-instance-identifier", origen,
  "--target-db-instance-identifier", destino,
  "--use-latest-restorable-time",
  "--db-instance-class", src.DBInstanceClass,
  "--db-parameter-group-name", src.DBParameterGroups[0].DBParameterGroupName,
  "--vpc-security-group-ids", src.VpcSecurityGroups[0].VpcSecurityGroupId,
  "--publicly-accessible", "--no-multi-az", "--storage-type", "gp2",
  "--query", "DBInstance.DBInstanceStatus",
);
execFileSync("aws", ["rds", "wait", "db-instance-available", "--db-instance-identifier", destino, "--region", "us-east-1"]);
const disponibleMs = Date.now() - t0;
const dst = JSON.parse(aws("rds", "describe-db-instances", "--db-instance-identifier", destino, "--query", "DBInstances[0]"));

const c = await conectar(dst.Endpoint.Address);
const despues = (await c.query(CONTEOS)).rows[0];
const fts = (await c.query("select count(*)::int as n from piece where search_tsv @@ websearch_to_tsquery('spanish', 'madera')")).rows[0].n;
const escritura = await c
  .query("insert into thesaurus_term (label) values ('Prueba restauración') returning label_norm")
  .then((x) => x.rows[0].label_norm)
  .catch((e: Error) => `ERROR: ${e.message}`);
const version = (await c.query("select version() as v")).rows[0].v as string;
await c.end();

const iguales = JSON.stringify(antes) === JSON.stringify(despues);
const ok = iguales && despues.tsv_null === 0 && fts > 0 && !String(escritura).startsWith("ERROR");
aws("rds", "delete-db-instance", "--db-instance-identifier", destino, "--skip-final-snapshot", "--delete-automated-backups", "--query", "DBInstance.DBInstanceStatus");

const o = await origin();
const csv = new CsvWriter("e6_backup.csv", newRunId("E6-restore-rds"), o.label, "infra/aws-academico/restaurar.ts");
for (const [m, v, u] of [
  ["restore_available_ms", disponibleMs, "ms"],
  ["restored_pieces", despues.pieces, "rows"],
  ["counts_equal", iguales ? 1 : 0, "bool"],
  ["fts_hits_after_restore", fts, "rows"],
  ["restore_ok", ok ? 1 : 0, "bool"],
] as const)
  csv.write({ experimento: "E6", objetivo: "aws-rds-pitr", config: { origen, version: version.split(" ").slice(0, 2).join(" ") }, metrica: m, muestra: 1, valor: v, unidad: u });
console.log(JSON.stringify({ ok, disponibleMin: +(disponibleMs / 60000).toFixed(1), antes, despues, fts, escritura, version: version.split(",")[0] }));
console.log(ok ? "RNF-14 restauración (RDS, a un punto en el tiempo): PASA" : "RNF-14 restauración: NO PASA");
console.log(`instancia ${destino} en borrado`);
