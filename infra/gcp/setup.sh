#!/usr/bin/env bash
# E1/E5 — Prepara el proyecto GCP una sola vez (idempotente). Requiere H3 (proyecto, billing, presupuesto, gcloud auth).
#   bash infra/gcp/setup.sh
# Crea: APIs, Artifact Registry con limpieza (conservar 2 imágenes), cola de Cloud Tasks y la cuenta de servicio.
source "$(dirname "$0")/../lib.sh"
need GCP_PROJECT_ID GCP_REGION
REPO="${GCP_ARTIFACT_REPO:-mapache-lab}"
QUEUE="${CLOUD_TASKS_QUEUE:-imports}"
SA="lab-api@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
gcloud config set project "$GCP_PROJECT_ID" >/dev/null

step "Habilitando APIs"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudtasks.googleapis.com \
  monitoring.googleapis.com iam.googleapis.com cloudbilling.googleapis.com billingbudgets.googleapis.com

step "Artifact Registry $REPO ($GCP_REGION) con política de limpieza"
gcloud artifacts repositories describe "$REPO" --location "$GCP_REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$GCP_REGION" --description="mapache lab"
# Capa gratuita: 0,5 GB de almacenamiento. Se conservan las 2 versiones más recientes y se borra el resto
# (las políticas tardan ~1 día en aplicarse: https://docs.cloud.google.com/artifact-registry/docs/repositories/cleanup-policy).
cat > "$ROOT/infra/gcp/.cleanup-policy.json" <<'JSON'
[
  {"name": "keep-2-recent", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 2}},
  {"name": "delete-rest", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "1d"}}
]
JSON
gcloud artifacts repositories set-cleanup-policies "$REPO" --location="$GCP_REGION" --policy="$ROOT/infra/gcp/.cleanup-policy.json" --no-dry-run

step "Cola de Cloud Tasks $QUEUE (1 despacho a la vez, reintentos con backoff)"
gcloud tasks queues describe "$QUEUE" --location "$GCP_REGION" >/dev/null 2>&1 || \
  gcloud tasks queues create "$QUEUE" --location="$GCP_REGION" \
    --max-concurrent-dispatches=1 --max-dispatches-per-second=1 --max-attempts=5 --min-backoff=15s --max-backoff=120s

step "Cuenta de servicio de la API ($SA)"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || gcloud iam service-accounts create lab-api --display-name "mapache lab api"
for role in roles/cloudtasks.enqueuer roles/run.developer roles/logging.logWriter roles/monitoring.metricWriter; do
  gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" --member "serviceAccount:$SA" --role "$role" --condition=None >/dev/null
done
# Para ejecutar el Cloud Run Job "como" sí misma (actAs).
gcloud iam service-accounts add-iam-policy-binding "$SA" --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser >/dev/null

step "Docker → Artifact Registry"
gcloud auth configure-docker "${GCP_REGION}-docker.pkg.dev" --quiet
echo "Listo. Siguiente: bash infra/gcp/deploy.sh"
