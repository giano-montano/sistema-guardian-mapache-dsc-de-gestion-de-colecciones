#!/usr/bin/env bash
# E6 (RNF-14) — Carga en GitHub Actions los secretos del respaldo, leyéndolos de .env sin imprimirlos.
#   bash infra/backup/github-setup.sh
# Requiere `gh auth status` correcto con permiso sobre el repo. Publicar el workflow en `main` (donde
# GitHub ejecuta los cron) es aparte y solo con orden del arquitecto: ver HUMAN_STEPS.
source "$(dirname "$0")/../lib.sh"
need DATABASE_URL_DIRECT S3_ENDPOINT S3_REGION S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY
S3_BUCKET_BACKUPS="${S3_BUCKET_BACKUPS:-mapache-lab-backups}"
REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
for k in DATABASE_URL_DIRECT S3_ENDPOINT S3_REGION S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_BUCKET_BACKUPS; do
  # El valor va por stdin: no queda en la línea de comandos ni en la terminal.
  printf '%s' "${!k}" | gh secret set "$k" --repo "$REPO" >/dev/null
  echo "  $k ✓"
done
step "Secretos en $REPO"
gh secret list --repo "$REPO"
