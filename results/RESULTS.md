# Resultados del laboratorio

Cada número lleva fecha, origen, región, configuración y comando. Los datos crudos están en `results/raw/`. Las cifras de capa gratuita citan la URL oficial y la fecha de consulta.

## E0: RTT desde Lima a regiones candidatas (insumo de D-06)

- **Fecha:** 2026-10-01
- **Origen:** Lima, San Isidro (AS265691)
- **Métrica:** tiempo de conexión TCP a `dynamodb.<región>.amazonaws.com`, n=15
- **Comando:** `bash bench/rtt-aws.sh`
- **Crudo:** `raw/e0_rtt_lima_aws.csv`

| Región | p50 | mín | máx |
|---|---|---|---|
| sa-east-1 | 110 ms | 87 ms | 145 ms |
| us-east-1 | 124 ms | 106 ms | 199 ms |
| us-east-2 | 134 ms | 116 ms | 181 ms |
| us-west-2 | 156 ms | 144 ms | 233 ms |

Limitación: es una aproximación del RTT de red hacia AWS. No mide Cloud Run ni Render directamente; eso se mide en E1.

## E1: Runtime
_Pendiente._

## E2: PostgreSQL
_Pendiente._

## E3: Vectorial
_Pendiente._

## E4: Worker de medios
_Pendiente._

## E5: Guardarraíles de costo
_Pendiente._

## Matriz final (criterio × candidato)
_Se llena al cerrar E1 a E3. Cada celda lleva un número medido o una cita oficial con fecha._
