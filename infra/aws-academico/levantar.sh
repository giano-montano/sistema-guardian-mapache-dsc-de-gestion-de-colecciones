#!/usr/bin/env bash
# AWS académica: levanta el prototipo completo en el Learner Lab con un comando (D-23).
#   bash infra/aws-academico/levantar.sh          crea o actualiza todo
#   bash infra/aws-academico/levantar.sh bajar    destruye todo (el bucket de estado se conserva)
# Requiere: credenciales de la sesión del lab en ~/.aws/credentials, Node 22, la CLI de AWS y Terraform
# (TERRAFORM=ruta si no está en el PATH). No imprime secretos.
set -euo pipefail
cd "$(dirname "$0")/../.."
export TERRAFORM="${TERRAFORM:-terraform}"
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""
export TF_VAR_git_sha="$(git rev-parse --short HEAD)"
tf() { node infra/with-env.mjs .env.aws "$TERRAFORM" -chdir=infra/aws-academico "$@"; }

node infra/aws-academico/secretos.mjs init

# Estado en S3 con bloqueo nativo (use_lockfile). El bucket se crea una vez, fuera de Terraform.
if [ ! -f infra/aws-academico/backend.hcl ]; then
  bucket="matp-lab-tfstate-$(node -e 'console.log(require("crypto").randomBytes(3).toString("hex"))')"
  aws s3api create-bucket --bucket "$bucket" --query Location --output text >/dev/null
  aws s3api put-bucket-versioning --bucket "$bucket" --versioning-configuration Status=Enabled
  aws s3api put-public-access-block --bucket "$bucket" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  printf 'bucket       = "%s"\nkey          = "aws-academico/terraform.tfstate"\nregion       = "us-east-1"\nuse_lockfile = true\n' "$bucket" > infra/aws-academico/backend.hcl
fi
tf init -input=false -backend-config=backend.hcl >/dev/null

# Bucket de medios: lo crea la CLI (una SCP del lab niega leer su Object Lock, y aws_s3_bucket lo lee).
bucket_medios="$(node -e 'const e=require("node:util").parseEnv(require("fs").readFileSync(".env.aws","utf8"));console.log(e.TF_VAR_bucket_medios||"")')"
if [ -z "$bucket_medios" ]; then
  bucket_medios="matp-lab-medios-$(node -e 'console.log(require("crypto").randomBytes(3).toString("hex"))')"
  echo "TF_VAR_bucket_medios=$bucket_medios" >> .env.aws
fi
aws s3api head-bucket --bucket "$bucket_medios" 2>/dev/null || aws s3api create-bucket --bucket "$bucket_medios" --query Location --output text >/dev/null

if [ "${1:-}" = "bajar" ]; then
  tf destroy -input=false -auto-approve
  node infra/aws-academico/vaciar-bucket.mjs "$bucket_medios"
  aws s3api delete-bucket --bucket "$bucket_medios"
  aws ssm delete-parameters --names $(aws ssm get-parameters-by-path --path /matp-lab/ --query "Parameters[].Name" --output text) >/dev/null 2>&1 || true
  exit 0
fi

node infra/aws-academico/build.mjs
tf apply -input=false -auto-approve
node infra/aws-academico/secretos.mjs ssm
# Migraciones desde la máquina local: la BD es pública con TLS verificado (D-20).
ENV_FILE=.env.aws npm run migrate -w api
# Instancias nuevas, para que lean los secretos recién cargados.
aws lambda update-function-configuration --function-name "$(tf output -raw funcion)" \
  --description "secretos $(date -u +%Y%m%dT%H%M%SZ)" --query LastUpdateStatus --output text >/dev/null
aws lambda wait function-updated-v2 --function-name "$(tf output -raw funcion)"
echo "Listo: $(tf output -raw function_url)"
