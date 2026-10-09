#!/usr/bin/env bash
# E1 — Crea el servicio web Free en Render (Virginia) vía API, desde el MISMO Dockerfile y commit.
#   bash infra/render/create.sh        (una sola vez; requiere H5 y la rama lab en GitHub)
# API: https://api-docs.render.com/reference/create-service
source "$(dirname "$0")/../lib.sh"
need RENDER_API_KEY
API=https://api.render.com/v1
H=(-H "Authorization: Bearer $RENDER_API_KEY" -H "Accept: application/json" -H "Content-Type: application/json")
OWNER="${RENDER_OWNER_ID:-$(curl -fsS "${H[@]}" "$API/owners?limit=1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s)[0].owner.id))")}"
REPO_URL="${RENDER_REPO_URL:-$(git -C "$ROOT" remote get-url origin | sed 's/\.git$//')}"
BRANCH="${RENDER_BRANCH:-lab}"
git -C "$ROOT" ls-remote --exit-code --heads origin "$BRANCH" >/dev/null || { echo "La rama $BRANCH no está en GitHub: haz git push -u origin $BRANCH primero." >&2; exit 1; }
ENVJSON="$(node "$ROOT/infra/runtime-env.mjs" json render "")"
BODY=$(node -e "
const env = JSON.parse(process.argv[1]);
console.log(JSON.stringify({
  type: 'web_service', name: 'mapache-lab-api', ownerId: process.argv[2], repo: process.argv[3], branch: process.argv[4],
  autoDeployTrigger: 'off', envVars: env,
  serviceDetails: { runtime: 'docker', plan: 'free', region: 'virginia', healthCheckPath: '/health', numInstances: 1,
    envSpecificDetails: { dockerfilePath: './api/Dockerfile', dockerContext: '.' } }
}))" "$ENVJSON" "$OWNER" "$REPO_URL" "$BRANCH")
step "Creando servicio en Render (owner $OWNER, $REPO_URL@$BRANCH)"
OUT="$(curl -sS "${H[@]}" -X POST "$API/services" -d "$BODY")"
echo "$OUT" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s); const sv=j.service??j; if(!sv.id){console.error(s);process.exit(1)}; console.log('RENDER_SERVICE_ID='+sv.id); console.log('BENCH_RENDER_URL='+(sv.serviceDetails?.url??'(ver dashboard)'))})"
echo "Copia RENDER_SERVICE_ID y BENCH_RENDER_URL a .env y luego: bash infra/render/deploy.sh"
