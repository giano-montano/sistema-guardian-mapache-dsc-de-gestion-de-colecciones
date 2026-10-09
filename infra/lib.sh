#!/usr/bin/env bash
# Utilidades comunes de infra/. Carga .env (o ENV_FILE) sin imprimir valores.
set -euo pipefail
# pwd -W (Git Bash) da la ruta nativa C:/...: con MSYS_NO_PATHCONV=1, git.exe y node no entienden /c/...
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && { pwd -W 2>/dev/null || pwd; })"
ENV_FILE="${ENV_FILE:-$ROOT/.env}"
[ -f "$ENV_FILE" ] || { echo "No existe $ENV_FILE" >&2; exit 1; }
# Sin `source`: el script se relanza una vez con las variables de .env ya en su entorno
# (infra/with-env.mjs). Así ningún valor pasa por el parser del shell ni por eval.
if [ "${LAB_ENV_LOADED:-}" != "1" ]; then
  exec node "$ROOT/infra/with-env.mjs" "$ENV_FILE" "$BASH" "$0" "$@"
fi
export MSYS_NO_PATHCONV=1   # Git Bash en Windows: no convertir rutas tipo /app
need() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "Falta $v en $ENV_FILE" >&2; exit 1; }; done; }
step() { printf '\n\033[1m→ %s\033[0m\n' "$*"; }
git_sha() { git -C "$ROOT" rev-parse --short HEAD; }
require_clean() {
  if [ -n "$(git -C "$ROOT" status --porcelain -- api)" ] && [ "${ALLOW_DIRTY:-0}" != "1" ]; then
    echo "api/ tiene cambios sin commit: lo desplegado no correspondería a ningún commit. Haz commit o usa ALLOW_DIRTY=1." >&2; exit 1
  fi
}
