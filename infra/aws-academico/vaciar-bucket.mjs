// Vacía un bucket versionado (todas las versiones y marcadores de borrado) para poder borrarlo.
//   node infra/aws-academico/vaciar-bucket.mjs <bucket>
// Solo lo usa `levantar.sh bajar`: la app nunca borra objetos (transicion-desde-aws.md, sección 3).
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const bucket = process.argv[2];
if (!bucket) throw new Error("uso: vaciar-bucket.mjs <bucket>");
const aws = (...a) =>
  JSON.parse(execFileSync("aws", [...a, "--region", "us-east-1", "--output", "json"], { encoding: "utf8" }) || "{}");
let total = 0;
for (;;) {
  const r = aws("s3api", "list-object-versions", "--bucket", bucket, "--max-items", "1000");
  const objetos = [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])].map((v) => ({
    Key: v.Key,
    VersionId: v.VersionId,
  }));
  if (!objetos.length) break;
  const f = path.join(os.tmpdir(), `vaciar-${bucket}.json`);
  fs.writeFileSync(f, JSON.stringify({ Objects: objetos, Quiet: true }));
  execFileSync(
    "aws",
    ["s3api", "delete-objects", "--bucket", bucket, "--delete", `file://${f}`, "--region", "us-east-1"],
    { stdio: "ignore" },
  );
  fs.rmSync(f);
  total += objetos.length;
}
console.log(`${bucket}: ${total} versiones borradas`);
