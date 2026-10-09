#!/usr/bin/env bash
# E1 — Construye la imagen en local, la sube a Artifact Registry y despliega el servicio y el job.
#   bash infra/gcp/deploy.sh                 # facturación por request (por defecto)
#   BILLING=instance bash infra/gcp/deploy.sh  # facturación por instancia (CPU fuera de requests)
# Cloud Run: min-instances=0, max-instances=2, región co-ubicada con Neon (us-east4 ↔ aws-us-east-1), gzip en la app.
source "$(dirname "$0")/../lib.sh"
need GCP_PROJECT_ID GCP_REGION DATABASE_URL BETTER_AUTH_SECRET MEDIA_TOKEN_SECRET INTERNAL_TASK_TOKEN LAB_ADMIN_TOKEN
require_clean
REPO="${GCP_ARTIFACT_REPO:-mapache-lab}"
SERVICE="${CLOUD_RUN_SERVICE:-mapache-lab-api}"
JOB="${CLOUD_RUN_JOB_NAME:-mapache-lab-import}"
SA="lab-api@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
SHA="$(git_sha)"
IMAGE="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${REPO}/api:${SHA}"
BILLING="${BILLING:-request}"
THROTTLE=$([ "$BILLING" = "instance" ] && echo "--no-cpu-throttling" || echo "--cpu-throttling")

step "Build $IMAGE (linux/amd64)"
docker build --platform linux/amd64 -f "$ROOT/api/Dockerfile" --build-arg GIT_SHA="$SHA" -t "$IMAGE" "$ROOT"
docker push "$IMAGE"

step "Variables de entorno (archivo temporal fuera del repo)"
ENVFILE="$(mktemp)"; trap 'rm -f "$ENVFILE"' EXIT
URL="$(gcloud run services describe "$SERVICE" --region "$GCP_REGION" --format='value(status.url)' 2>/dev/null || true)"
node "$ROOT/infra/runtime-env.mjs" yaml cloudrun "${URL:-https://pending.invalid}" > "$ENVFILE"

step "Servicio $SERVICE ($BILLING-based)"
gcloud run deploy "$SERVICE" --image "$IMAGE" --region "$GCP_REGION" --service-account "$SA" \
  --min-instances 0 --max-instances "${CLOUD_RUN_MAX_INSTANCES:-2}" --cpu 1 --memory 512Mi \
  --concurrency 80 --timeout 900 --cpu-boost $THROTTLE --no-invoker-iam-check \
  --env-vars-file "$ENVFILE" --labels "lab=mapache,git=$SHA" --quiet
NEWURL="$(gcloud run services describe "$SERVICE" --region "$GCP_REGION" --format='value(status.url)')"
if [ "$NEWURL" != "$URL" ]; then
  step "Primera vez: fijando SELF_URL y BETTER_AUTH_URL = $NEWURL"
  node "$ROOT/infra/runtime-env.mjs" yaml cloudrun "$NEWURL" > "$ENVFILE"
  gcloud run services update "$SERVICE" --region "$GCP_REGION" --env-vars-file "$ENVFILE" --quiet
fi

step "Job $JOB (misma imagen, args dist/job.js <lote>)"
gcloud run jobs deploy "$JOB" --image "$IMAGE" --region "$GCP_REGION" --service-account "$SA" \
  --tasks 1 --max-retries 3 --task-timeout 30m --cpu 1 --memory 512Mi \
  --args "dist/job.js" --env-vars-file "$ENVFILE" --labels "lab=mapache,git=$SHA" --quiet

step "Verificación"
curl -fsS "$NEWURL/health" | head -c 400; echo
echo
echo "BENCH_CLOUDRUN_URL=$NEWURL   ← cópialo a .env si cambió"
