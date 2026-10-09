#!/usr/bin/env bash
# E5a — NO SE EJECUTA SIN ORDEN DEL ARQUITECTO (decisión en E5). Ver index.js para las consecuencias.
#   CONFIRM=si bash infra/billing-killswitch/deploy.sh
# Requiere: presupuesto de H3 conectado al tema Pub/Sub "budget-alerts" (Facturación → Presupuestos →
# editar → "Administrar notificaciones" → "Conectar un tema de Pub/Sub") y ser administrador de la cuenta de facturación.
source "$(dirname "$0")/../lib.sh"
need GCP_PROJECT_ID GCP_REGION GCP_BILLING_ACCOUNT_ID
if [ "${CONFIRM:-}" != "si" ]; then
  echo "Falta CONFIRM=si. Esto apaga TODO el proyecto si se supera el presupuesto."
  exit 1
fi
TOPIC=budget-alerts
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com eventarc.googleapis.com pubsub.googleapis.com cloudbilling.googleapis.com
gcloud pubsub topics describe "$TOPIC" >/dev/null 2>&1 || gcloud pubsub topics create "$TOPIC"
gcloud functions deploy stop-billing --gen2 --runtime nodejs22 --region "$GCP_REGION" \
  --source "$ROOT/infra/billing-killswitch" --entry-point stopBilling --trigger-topic "$TOPIC" --quiet
SA="$(gcloud functions describe stop-billing --region "$GCP_REGION" --format='value(serviceConfig.serviceAccountEmail)')"
# El ejemplo oficial otorga roles/billing.admin sobre la CUENTA de facturación a la cuenta de servicio de la función.
gcloud billing accounts add-iam-policy-binding "$GCP_BILLING_ACCOUNT_ID" --member "serviceAccount:$SA" --role roles/billing.admin
echo "Listo. Para probarlo (APAGA el proyecto):"
echo "  gcloud pubsub topics publish $TOPIC --message='{\"costAmount\":2,\"budgetAmount\":1}'"
