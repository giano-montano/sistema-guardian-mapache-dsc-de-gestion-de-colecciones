# Funciones y nombres que comparten levantar.sh y desplegar.sh. Se carga con `source`; no se ejecuta solo.
# Los nombres de los buckets salen del id de la cuenta: no hay que guardarlos en ningún lado, y el CD los calcula igual.

export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""
# En Git Bash (Windows), sin esto los nombres de SSM como /matp/DB_PASSWORD se convierten en rutas de Windows.
export MSYS_NO_PATHCONV=1
PREFIJO=matp
BD="$PREFIJO-bd"

# En GitHub Actions, el error sale como anotación en el resumen del job.
error() {
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error::$*"; else echo "ERROR: $*" >&2; fi
  exit 1
}

verificar_credenciales() {
  CUENTA="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" ||
    error "Las credenciales del Learner Lab no sirven o vencieron (duran 4 h). Abre el lab, corre 'bash infra/aws-academico/cargar-credenciales.sh' y vuelve a intentar."
  BUCKET_ESTADO="$PREFIJO-tfstate-$CUENTA"
  BUCKET_MEDIOS="$PREFIJO-medios-$CUENTA"
}

# Lee un parámetro SecureString de SSM y lo deja en la variable $2, enmascarado en los logs de Actions por si algo
# llegara a imprimirlo. No usa $(...): dentro de una subshell, la máscara terminaría en el valor.
secreto() {
  local valor
  valor="$(aws ssm get-parameter --name "$1" --with-decryption --query Parameter.Value --output text 2>/dev/null)" ||
    error "Falta el secreto $1 en SSM: corre 'bash infra/aws-academico/levantar.sh' una vez."
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$valor"; fi
  printf -v "$2" '%s' "$valor"
}

tf() { "${TERRAFORM:-terraform}" -chdir=infra/aws-academico "$@"; }

tf_init() {
  tf init -input=false -reconfigure \
    -backend-config="bucket=$BUCKET_ESTADO" \
    -backend-config="key=aws-academico/terraform.tfstate" \
    -backend-config="region=us-east-1" \
    -backend-config="use_lockfile=true" >/dev/null
}
