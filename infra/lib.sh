#!/usr/bin/env bash
# Utilidades comunes de infra/. Carga .env (o ENV_FILE) sin imprimir valores.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env}"
[ -f "$ENV_FILE" ] || { echo "No existe $ENV_FILE" >&2; exit 1; }
set -a; . "$ENV_FILE"; set +a
export MSYS_NO_PATHCONV=1   # Git Bash en Windows: no convertir rutas tipo /app
need() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "Falta $v en $ENV_FILE" >&2; exit 1; }; done; }
step() { printf '\n\033[1m→ %s\033[0m\n' "$*"; }
git_sha() { git -C "$ROOT" rev-parse --short HEAD; }
require_clean() {
  if [ -n "$(git -C "$ROOT" status --porcelain -- api)" ] && [ "${ALLOW_DIRTY:-0}" != "1" ]; then
    echo "api/ tiene cambios sin commit: lo desplegado no correspondería a ningún commit. Haz commit o usa ALLOW_DIRTY=1." >&2; exit 1
  fi
}
