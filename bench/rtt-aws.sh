#!/usr/bin/env bash
# E0 — RTT aproximado (tiempo de conexión TCP) desde la máquina del arquitecto (Lima)
# hacia endpoints regionales de AWS, donde viven Neon y otros proveedores.
# Uso: bash bench/rtt-aws.sh [muestras]   → agrega filas a results/raw/e0_rtt_lima_aws.csv
set -euo pipefail
N="${1:-15}"
OUT="results/raw/e0_rtt_lima_aws.csv"
[ -f "$OUT" ] || echo "fecha_utc,origen,destino,region,metrica,muestra,valor_s,comando" > "$OUT"
ORIGEN="$(curl -s https://ipinfo.io/city)($(curl -s https://ipinfo.io/org | cut -d' ' -f1))"
TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
for r in us-east-1 us-east-2 us-west-2 sa-east-1; do
  for i in $(seq 1 "$N"); do
    v=$(curl -s -o /dev/null -w "%{time_connect}" "https://dynamodb.$r.amazonaws.com/")
    echo "$TS,$ORIGEN,dynamodb.$r.amazonaws.com,$r,tcp_connect,$i,$v,bench/rtt-aws.sh" >> "$OUT"
  done
done
echo "OK → $OUT"
