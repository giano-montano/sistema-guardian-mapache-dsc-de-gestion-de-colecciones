#!/usr/bin/env bash
# E4/E9 — Worker de medios (proxy a B2, D-12) + keep-alive de Render. Requiere H6 y los buckets de
# infra/b2/setup.ts. Ya no crea buckets: R2 pidió tarjeta y quedó descartado (D-12).
#   bash infra/cloudflare/setup.sh
source "$(dirname "$0")/../lib.sh"
need CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN MEDIA_TOKEN_SECRET S3_ENDPOINT S3_REGION S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY
export CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
MEDIA="${S3_BUCKET_MEDIA:-mapache-lab-media}"
W() { npx --prefix "$ROOT/worker" wrangler "$@"; }
cd "$ROOT/worker"

step "Cuenta"
W whoami

VARS=(--var "S3_ENDPOINT:$S3_ENDPOINT" --var "S3_REGION:$S3_REGION" --var "S3_BUCKET_MEDIA:$MEDIA" --var "ALLOWED_ORIGINS:${ALLOWED_ORIGINS:-}")
# Keep-alive solo si el runtime elegido es Render (D-11). Con Vercel no hace falta: KEEPALIVE_RUNTIME=none.
if [ "${KEEPALIVE_RUNTIME:-render}" = "render" ] && [ -n "${BENCH_RENDER_URL:-}" ]; then
  VARS+=(--var "KEEPALIVE_URL:${BENCH_RENDER_URL%/}/health")
else
  echo "Keep-alive apagado (KEEPALIVE_RUNTIME=${KEEPALIVE_RUNTIME:-render}, BENCH_RENDER_URL=${BENCH_RENDER_URL:+definida})."
fi

step "Deploy del Worker"
W deploy "${VARS[@]}"

step "Secretos (por stdin, sin mostrarlos)"
for k in MEDIA_TOKEN_SECRET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
  printf '%s' "${!k}" | W secret put "$k" >/dev/null
  echo "  $k ✓"
done
echo "Si es la primera vez: copia la URL *.workers.dev a .env como MEDIA_WORKER_URL y vuelve a desplegar la API."
