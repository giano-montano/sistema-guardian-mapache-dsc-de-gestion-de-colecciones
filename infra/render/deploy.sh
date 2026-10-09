#!/usr/bin/env bash
# E1 — Sincroniza variables y despliega en Render el commit actual (el que mide el bench).
#   bash infra/render/deploy.sh
# autoDeploy está apagado: cada build consume minutos de pipeline (500/mes en Hobby).
source "$(dirname "$0")/../lib.sh"
need RENDER_API_KEY RENDER_SERVICE_ID BENCH_RENDER_URL
require_clean
API=https://api.render.com/v1
H=(-H "Authorization: Bearer $RENDER_API_KEY" -H "Accept: application/json" -H "Content-Type: application/json")
SHA_FULL="$(git -C "$ROOT" rev-parse HEAD)"
git -C "$ROOT" branch -r --contains "$SHA_FULL" | grep -q . || { echo "El commit $SHA_FULL no está en GitHub: haz push primero." >&2; exit 1; }

step "Variables de entorno (reemplaza el conjunto completo)"
ENVJSON="$(node "$ROOT/infra/runtime-env.mjs" json render "$BENCH_RENDER_URL")"
# GIT_SHA no llega como build-arg en Render: se pasa como variable para que /health lo reporte.
ENVJSON="$(node -e "const e=JSON.parse(process.argv[1]); e.push({key:'GIT_SHA', value: process.argv[2]}); console.log(JSON.stringify(e))" "$ENVJSON" "$(git_sha)")"
curl -fsS "${H[@]}" -X PUT "$API/services/$RENDER_SERVICE_ID/env-vars" -d "$ENVJSON" >/dev/null

step "Deploy del commit $(git_sha)"
DEPLOY="$(curl -fsS "${H[@]}" -X POST "$API/services/$RENDER_SERVICE_ID/deploys" -d "{\"commitId\":\"$SHA_FULL\",\"clearCache\":\"do_not_clear\"}")"
ID="$(echo "$DEPLOY" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).id))")"
for i in $(seq 1 90); do
  # Un fallo transitorio de la API (respuesta vacía o no JSON) no corta la espera.
  ST="$(curl -fsS "${H[@]}" "$API/services/$RENDER_SERVICE_ID/deploys/$ID" 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).status)}catch{console.log('sin-respuesta')}})" || true)"
  printf '\r  %s (%ss)   ' "$ST" "$((i*10))"
  case "$ST" in live) break ;; build_failed|update_failed|canceled|deactivated) echo; exit 1 ;; esac
  sleep 10
done
echo; curl -fsS "$BENCH_RENDER_URL/health" | head -c 400; echo
