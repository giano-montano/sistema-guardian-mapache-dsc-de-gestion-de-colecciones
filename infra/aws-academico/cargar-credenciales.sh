#!/usr/bin/env bash
# Copia las credenciales de la sesión del Learner Lab a los secretos del repo en GitHub, sin mostrarlas (A-07).
#   bash infra/aws-academico/cargar-credenciales.sh
# Se corre cada vez que se abre el lab y ANTES de hacer el merge a main: las credenciales cambian en cada sesión y
# vencen a las 4 h. Lee el perfil `default` de ~/.aws/credentials (AWS_PROFILE para otro) y necesita `gh` con
# sesión iniciada y permiso de administración del repo.
set -euo pipefail
perfil="${AWS_PROFILE:-default}"

AWS_PROFILE="$perfil" aws sts get-caller-identity --query Account --output text >/dev/null 2>&1 || {
  echo "ERROR: las credenciales del perfil «$perfil» no sirven. Copia las de la sesión actual del lab (AWS Details → AWS CLI) a ~/.aws/credentials." >&2
  exit 1
}
for clave in aws_access_key_id aws_secret_access_key aws_session_token; do
  # El valor va por la tubería, nunca a la terminal ni como argumento.
  aws configure get "$clave" --profile "$perfil" | gh secret set "$(echo "$clave" | tr '[:lower:]' '[:upper:]')" --app actions
done
echo "Listo: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY y AWS_SESSION_TOKEN cargados en GitHub. Vencen con la sesión del lab."
