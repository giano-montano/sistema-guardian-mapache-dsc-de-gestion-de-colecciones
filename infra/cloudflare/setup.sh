#!/usr/bin/env bash
# E4/E6/E9 — Buckets R2 privados, secreto del Worker y despliegue. Requiere H6.
#   bash infra/cloudflare/setup.sh
source "$(dirname "$0")/../lib.sh"
need CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN MEDIA_TOKEN_SECRET
export CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
MEDIA="${R2_BUCKET_MEDIA:-mapache-lab-media}"
BACKUPS="${R2_BUCKET_BACKUPS:-mapache-lab-backups}"
W() { npx --prefix "$ROOT/worker" wrangler "$@"; }
cd "$ROOT/worker"

step "Cuenta"
W whoami
for b in "$MEDIA" "$BACKUPS"; do
  step "Bucket $b (ubicación ENAM: este de Norteamérica, junto a Neon y Render)"
  W r2 bucket info "$b" >/dev/null 2>&1 || W r2 bucket create "$b" --location enam
  # RF-50: nunca público. r2.dev desactivado y sin dominio propio.
  W r2 bucket dev-url disable "$b" --force 2>/dev/null || true
  W r2 bucket dev-url get "$b"
  W r2 bucket domain list "$b" || true
done

step "Secreto compartido con la API"
printf '%s' "$MEDIA_TOKEN_SECRET" | W secret put MEDIA_TOKEN_SECRET

step "Deploy del Worker (medios + keep-alive de Render)"
if [ -n "${BENCH_RENDER_URL:-}" ]; then
  W deploy --var "KEEPALIVE_URL:${BENCH_RENDER_URL%/}/health"
else
  echo "Sin BENCH_RENDER_URL: el keep-alive queda apagado. Vuelve a correr este script después de infra/render/create.sh."
  W deploy
fi
echo "Copia la URL *.workers.dev a .env como MEDIA_WORKER_URL y vuelve a desplegar la API (infra/render/deploy.sh)."
