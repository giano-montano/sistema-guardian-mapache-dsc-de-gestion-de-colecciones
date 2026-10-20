#!/usr/bin/env bash
# Levanta el prototipo desde cero en una cuenta del Learner Lab, o lo baja (A-05, A-09).
#   bash infra/aws-academico/levantar.sh          la primera vez (o tras bajarlo): buckets, secretos y despliegue
#   bash infra/aws-academico/levantar.sh bajar    destruye todo, salvo el bucket del estado de Terraform
# Crear o borrar recursos en la cuenta del lab se consulta con el arquitecto antes (AGENTS.md).
# Para los despliegues de todos los días no hace falta: los hace el CD (desplegar.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
source infra/aws-academico/comun.sh
verificar_credenciales

crear_bucket() {
  aws s3api head-bucket --bucket "$1" 2>/dev/null && return
  aws s3api create-bucket --bucket "$1" --query Location --output text >/dev/null
  aws s3api put-bucket-versioning --bucket "$1" --versioning-configuration Status=Enabled
  aws s3api put-public-access-block --bucket "$1" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  echo "Bucket creado: $1"
}

if [ "${1:-}" = "bajar" ]; then
  # Terraform lee el paquete de la Lambda aunque vaya a destruirla: si no se armó, basta con una carpeta no vacía.
  [ -d .build/lambda ] || { mkdir -p .build/lambda && echo "vacío" >.build/lambda/LEEME; }
  tf_init
  secreto /matp/DB_PASSWORD TF_VAR_db_password
  export TF_VAR_db_password TF_VAR_bucket_medios="$BUCKET_MEDIOS"
  # Primero se quita la protección contra borrado de la RDS; después se destruye todo.
  tf apply -input=false -auto-approve -no-color -var proteger_bd=false -target=aws_db_instance.bd
  tf destroy -input=false -auto-approve -no-color -var proteger_bd=false
  node infra/aws-academico/vaciar-bucket.mjs "$BUCKET_MEDIOS"
  aws s3api delete-bucket --bucket "$BUCKET_MEDIOS"
  for ruta in /matp/ /matp-infra/; do
    nombres="$(aws ssm get-parameters-by-path --path "$ruta" --query "Parameters[].Name" --output text)"
    [ -n "$nombres" ] && aws ssm delete-parameters --names $nombres >/dev/null
  done
  echo "Bajado. Se conserva $BUCKET_ESTADO (el estado de Terraform, vacío)."
  exit 0
fi

crear_bucket "$BUCKET_ESTADO"
crear_bucket "$BUCKET_MEDIOS"
# SSM es la única fuente de secretos: la Lambda lee /matp/ y el despliegue, además, /matp-infra/. Uno que ya existe no
# se toca. Rotar = borrarlo y volver a correr esto (la contraseña de la BD pide además subir db_password_version).
for nombre in /matp/DB_PASSWORD /matp/BETTER_AUTH_SECRET /matp-infra/ADMIN_CONTRASENA; do
  aws ssm get-parameter --name "$nombre" >/dev/null 2>&1 && continue
  valor="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))')"
  aws ssm put-parameter --name "$nombre" --type SecureString --value "$valor" >/dev/null
  echo "Secreto creado: $nombre"
done
bash infra/aws-academico/desplegar.sh
echo "La contraseña del usuario «admin» está en SSM: MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /matp-infra/ADMIN_CONTRASENA --with-decryption --query Parameter.Value --output text"
