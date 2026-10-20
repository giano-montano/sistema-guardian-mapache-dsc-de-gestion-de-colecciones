// AWS académica: secretos sin imprimirlos (D-23). Dos pasos:
//   node infra/aws-academico/secretos.mjs init        → crea .env.aws con secretos aleatorios (no pisa los que hay)
//   node infra/aws-academico/secretos.mjs ssm         → lee `terraform output -json`, carga los secretos en SSM
//                                                        (SecureString) y completa .env.aws con la URL y la BD
// Los valores viajan a la CLI de AWS en un archivo temporal que se borra al terminar, nunca por argumentos.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(root, ".env.aws");
const tfDir = path.join(root, "infra/aws-academico");
const terraform = process.env.TERRAFORM || "terraform";
const leer = () => (fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, "utf8")) : {});
const escribir = (env) => fs.writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
const azar = () => randomBytes(32).toString("base64url");

const paso = process.argv[2];
if (paso === "init") {
  const env = leer();
  const nuevos = [];
  for (const k of ["TF_VAR_db_password", "BETTER_AUTH_SECRET", "LAB_ADMIN_TOKEN", "MEDIA_TOKEN_SECRET", "INTERNAL_TASK_TOKEN", "BENCH_USER_PASSWORD"])
    if (!env[k]) (env[k] = azar()), nuevos.push(k);
  env.BENCH_USER_EMAIL ??= "bench-admin@lab.local";
  escribir(env);
  console.log(`.env.aws: ${nuevos.length} secretos generados (${nuevos.join(", ") || "ninguno"}). No se imprimió ningún valor.`);
} else if (paso === "ssm") {
  const env = leer();
  const out = JSON.parse(execFileSync(terraform, ["output", "-json"], { cwd: tfDir, encoding: "utf8" }));
  const v = (k) => out[k].value;
  const pw = encodeURIComponent(env.TF_VAR_db_password);
  const url = (ca) => `postgresql://matp:${pw}@${v("db_host")}:5432/matp?sslmode=verify-full&sslrootcert=${ca}`;
  const parametros = {
    DATABASE_URL: url("/var/task/rds-ca.pem"),
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    LAB_ADMIN_TOKEN: env.LAB_ADMIN_TOKEN,
    MEDIA_TOKEN_SECRET: env.MEDIA_TOKEN_SECRET,
    INTERNAL_TASK_TOKEN: env.INTERNAL_TASK_TOKEN,
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "matp-ssm-"));
  try {
    for (const [k, valor] of Object.entries(parametros)) {
      const f = path.join(tmp, `${k}.json`);
      fs.writeFileSync(f, JSON.stringify({ Name: `${v("ssm_prefix")}${k}`, Value: valor, Type: "SecureString", Overwrite: true }));
      execFileSync("aws", ["ssm", "put-parameter", "--region", "us-east-1", "--cli-input-json", `file://${f}`, "--output", "text", "--query", "Version"], {
        stdio: ["ignore", "ignore", "inherit"],
      });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // Para el bench y las migraciones desde la laptop (la BD es pública con TLS, D-20).
  const ca = path.join(root, ".aws-academico/rds-ca.pem").replace(/\\/g, "/");
  Object.assign(env, { BENCH_AWS_URL: v("function_url"), DATABASE_URL: url(ca), DATABASE_URL_DIRECT: url(ca), AWS_FUNCTION_NAME: v("funcion"), AWS_DB_INSTANCE: v("db_instancia"), S3_BUCKET_MEDIA: v("bucket_medios") });
  escribir(env);
  console.log(`SSM: ${Object.keys(parametros).length} parámetros SecureString bajo ${v("ssm_prefix")}. .env.aws completado. No se imprimió ningún valor.`);
} else {
  console.error("uso: node infra/aws-academico/secretos.mjs init|ssm");
  process.exit(2);
}
