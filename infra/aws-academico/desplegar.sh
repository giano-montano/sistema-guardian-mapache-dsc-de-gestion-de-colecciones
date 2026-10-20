#!/usr/bin/env bash
# Despliega el prototipo en la AWS académica (A-08). Lo corre el CD en cada push a main, y se puede correr a mano:
#   bash infra/aws-academico/desplegar.sh
# Pasos: arma el paquete, corre las migraciones, aplica Terraform (código e infraestructura) y crea el administrador
# inicial si todavía no hay usuarios. Es idempotente: correrlo dos veces no cambia nada.
# Requiere: credenciales del lab vigentes, que levantar.sh se haya corrido una vez, Node 22, pnpm, la CLI de AWS
# y Terraform (TERRAFORM=ruta si no está en el PATH). No imprime secretos.
set -euo pipefail
cd "$(dirname "$0")/../.."
source infra/aws-academico/comun.sh

verificar_credenciales
aws s3api head-bucket --bucket "$BUCKET_ESTADO" 2>/dev/null ||
  error "No existe $BUCKET_ESTADO: el entorno nunca se levantó en esta cuenta. Corre 'bash infra/aws-academico/levantar.sh'."

# Con la RDS detenida, Terraform y las migraciones fallan a medias. Fuera de las demos está detenida (A-02).
estado_bd="$(aws rds describe-db-instances --db-instance-identifier "$BD" --query 'DBInstances[0].DBInstanceStatus' --output text 2>/dev/null || echo no-existe)"
case "$estado_bd" in
  available | no-existe) ;;
  *) error "La BD $BD está «$estado_bd». Enciéndela con 'aws rds start-db-instance --db-instance-identifier $BD', espera a que esté «available» (~5 min) y relanza el despliegue." ;;
esac

echo "→ Paquete"
pnpm build
node infra/aws-academico/empaquetar.mjs

secreto /matp/DB_PASSWORD TF_VAR_db_password
export TF_VAR_db_password TF_VAR_bucket_medios="$BUCKET_MEDIOS" TF_VAR_git_sha="$(git rev-parse --short HEAD)"
tf_init

# Desde esta máquina (o el runner), porque la BD es pública con TLS verificado (A-02). DATABASE_URL vacía hace que
# la API arme la conexión con DB_HOST, aunque haya un api/.env local apuntando a otra BD.
# pwd -W da la ruta de Windows en Git Bash (C:/...), que es la que entiende Node; en Linux no existe y se usa pwd.
migrar() {
  echo "→ Migraciones"
  export DATABASE_URL="" DB_HOST="$1" DB_PASSWORD="$TF_VAR_db_password"
  export DB_CA_PATH="$(pwd -W 2>/dev/null || pwd)/.build/rds-ca.pem"
  pnpm migrar
}

# Las migraciones corren ANTES de publicar el código nuevo, mientras sirve el anterior: por eso son aditivas
# (guia-implementacion.md §3). Si una falla, el despliegue se corta y el código nuevo no se publica (A-08).
# La primera vez la BD no existe: el apply la crea y se migra después, antes de que alguien use la app.
if [ "$estado_bd" = available ]; then
  migrar "$(aws rds describe-db-instances --db-instance-identifier "$BD" --query 'DBInstances[0].Endpoint.Address' --output text)"
  echo "→ Terraform"
  tf apply -input=false -auto-approve -no-color
else
  echo "→ Terraform (primera vez: crea la BD)"
  tf apply -input=false -auto-approve -no-color
  migrar "$(tf output -raw db_host)"
fi

echo "→ Administrador inicial"
secreto /matp-infra/ADMIN_CONTRASENA ADMIN_CONTRASENA
ADMIN_CONTRASENA="$ADMIN_CONTRASENA" pnpm --filter @matp/api crear-admin

url="$(tf output -raw function_url)"
echo "Listo: $url"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "Desplegado \`$(git rev-parse --short HEAD)\` en $url" >>"$GITHUB_STEP_SUMMARY"
fi
