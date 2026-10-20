// Crea en SSM los secretos que todavía no existen, con valores al azar, sin imprimirlos (A-07).
//   node infra/aws-academico/secretos.mjs
// SSM es la única fuente: la Lambda lee /matp/ al iniciar; desplegar.sh lee lo que necesita en cada despliegue.
// /matp-infra/ guarda lo que solo usa el despliegue y la Lambda no debe cargar.
// Un secreto que ya existe no se toca: rotarlo es borrarlo y volver a correr esto (la contraseña de la BD, además,
// pide subir db_password_version en main.tf).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const SECRETOS = ["/matp/DB_PASSWORD", "/matp/BETTER_AUTH_SECRET", "/matp-infra/ADMIN_CONTRASENA"];
const aws = (args, opciones = {}) => execFileSync("aws", [...args, "--region", "us-east-1"], opciones);

const existe = (nombre) => {
  try {
    aws(["ssm", "get-parameter", "--name", nombre, "--query", "Parameter.Name", "--output", "text"], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "matp-ssm-"));
try {
  const creados = [];
  for (const nombre of SECRETOS) {
    if (existe(nombre)) continue;
    // base64url: sin caracteres que haya que escapar en una URL de conexión.
    const valor = randomBytes(32).toString("base64url");
    const archivo = path.join(tmp, "parametro.json");
    // El valor viaja en un archivo temporal, nunca como argumento (los argumentos se ven en la lista de procesos).
    fs.writeFileSync(archivo, JSON.stringify({ Name: nombre, Value: valor, Type: "SecureString" }));
    aws(["ssm", "put-parameter", "--cli-input-json", `file://${archivo}`, "--output", "text", "--query", "Version"], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    creados.push(nombre);
  }
  console.log(
    `SSM: ${creados.length ? `creados ${creados.join(", ")}` : "los secretos ya existían"}. No se imprimió ningún valor.`,
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
