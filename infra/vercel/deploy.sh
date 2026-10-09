#!/usr/bin/env bash
# D-11 / E1 — Despliega en Vercel Hobby (iad1, Fluid compute) el commit actual, la MISMA app que Render.
#   bash infra/vercel/deploy.sh
# Compila api/ con tsc, arma .vercel/output (build-output.mjs) y sube con `vercel deploy --prebuilt`.
source "$(dirname "$0")/../lib.sh"
need VERCEL_TOKEN
require_clean
V() { npx --yes vercel@63.1.0 "$@" --token "$VERCEL_TOKEN"; }

step "Proyecto y variables (valores no mostrados)"
URL="$(node "$ROOT/infra/vercel/project.mjs" env "$(git_sha)")"
echo "URL de producción: $URL"
if [ "${BENCH_VERCEL_URL:-}" != "$URL" ]; then
  if grep -q '^BENCH_VERCEL_URL=' "$ENV_FILE"; then sed -i "s|^BENCH_VERCEL_URL=.*|BENCH_VERCEL_URL=$URL|" "$ENV_FILE"; else echo "BENCH_VERCEL_URL=$URL" >> "$ENV_FILE"; fi
  echo "  BENCH_VERCEL_URL anotada en $(basename "$ENV_FILE")"
fi

step "Build (tsc + Build Output API)"
npm --prefix "$ROOT" run build -w api >/dev/null
node "$ROOT/infra/vercel/build-output.mjs"

step "Deploy de $(git_sha) a producción"
cd "$ROOT"
V deploy --prebuilt --prod --yes
for i in $(seq 1 30); do
  SHA="$(curl -fsS "$URL/health" 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).config.gitSha)}catch{console.log('')}})")"
  [ "$SHA" = "$(git_sha)" ] && break
  sleep 2
done
curl -fsS "$URL/health" | head -c 400; echo
