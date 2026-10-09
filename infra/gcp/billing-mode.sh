#!/usr/bin/env bash
# E1.8 / D-05 — Cambia el modo de facturación del servicio sin reconstruir la imagen.
#   bash infra/gcp/billing-mode.sh request | instance
# request:  CPU solo durante requests (capa gratuita 180 000 vCPU-s, 360 000 GiB-s, 2 M requests).
# instance: CPU siempre asignada mientras la instancia vive (capa gratuita 240 000 vCPU-s, 450 000 GiB-s).
# Fuente: https://cloud.google.com/run/pricing (consultar y anotar la fecha en RESULTS.md).
source "$(dirname "$0")/../lib.sh"
need GCP_REGION
SERVICE="${CLOUD_RUN_SERVICE:-mapache-lab-api}"
case "${1:-}" in
  request)  gcloud run services update "$SERVICE" --region "$GCP_REGION" --cpu-throttling --quiet ;;
  instance) gcloud run services update "$SERVICE" --region "$GCP_REGION" --no-cpu-throttling --quiet ;;
  *) echo "uso: billing-mode.sh request|instance"; exit 2 ;;
esac
gcloud run services describe "$SERVICE" --region "$GCP_REGION" --format='value(spec.template.metadata.annotations."run.googleapis.com/cpu-throttling")'
