# Resultados del laboratorio

Cada número lleva fecha, origen, región, configuración y comando. Los datos crudos están en `results/raw/` (una fila por muestra) y el contexto de cada corrida en `results/raw/runs/<run_id>.json`. Las tablas se generan con `npx tsx bench/report.ts <csv> --by ...`. Las cifras de capa gratuita citan la URL oficial y la fecha de consulta.

RNF-04 se evalúa contra **5 s** (D-08, cerrada el 2026-10-08). La columna de 3 s se conserva como dato.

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

Limitación: es una aproximación del RTT de red hacia AWS. No mide Render directamente; eso se mide en E1.

## F1: Fidelidad del dataset sintético

- **Fecha:** 2026-10-08 · **Comando:** `npm run compare-profile -w tools -- data/private/profile.json data/synth/matp-4380.profile.json`
- Estructura: **46/46 columnas** dentro de tolerancia (|Δ llenado| ≤ 3 pp, |Δ texto| ≤ 5 pp). 8 avisos de longitud, todos en columnas categóricas cortas.
- Volumen de texto por fila: real ≈ 523 caracteres, sintético ≈ 531 (+1,5 %). Tamaño del .xlsx: 2,1 MB frente a 2,2 MB.
- Implicación: el costo de parseo, el tamaño del JSONB y la mezcla de tipos del sintético representan al real. Su **contenido** no, y por eso la calidad semántica de E3 no se juzga con él.

## Validación local de las herramientas (no son resultados de nube)

Crudos en `results/raw/local/` (con `ENV_FILE=.env.local` el bench escribe ahí automáticamente). Se corrieron en la máquina del arquitecto contra Postgres 17 en Docker para probar que cada script funciona de punta a punta. **Ningún número de esta sección va a la matriz final.** Los que sirven como adelanto están marcados.

- **Fecha:** 2026-10-08 · **Origen:** Lima (AS265691) → localhost · **Dataset:** `synth-20000-s42`.

| Prueba | Resultado | Comando |
|---|---|---|
| Siembra de 20 000 piezas (importación inline) | 9,0 s, 8 colecciones, 39 357 identificadores | `bench/setup.ts --target local` |
| Latencia de todos los escenarios (n=40) | by-code p95 9 ms; list 49 ms; attr (CTE) 22 ms; fts 18 ms; semántica (pgvector, 256 dims) 13 ms | `bench/latency.ts --target local --exp LOCAL` |
| RNF-19 corte a mitad del bloque 3 (inline) | Tras el corte: 2/9 bloques y 1 000 filas, nada del bloque 3. Reanudó sola al vencer el lease; invariantes OK. **PASA** | `bench/resilience.ts --target local --mode inline --crash-after 2` |
| E4: Worker en `wrangler dev` | Lectura p50 9 ms; **6/6 casos negativos denegados** (401/403) | `bench/media.ts --target local --synthetic 2 --thumb` |
| E6: respaldo + restauración completa | Dump de 19,9 MB; restauración en BD vacía 8,7 s; conteos, FTS y columnas generadas OK. **PASA** | `infra/backup/backup.ts --local-only` + `restore-test.ts` |
| E8: exportación de 20 000 piezas | CSV 5,2 MB en 0,3 s; .xlsx 4,5 MB en 1,1 s; PDF en 1,4 s; RSS pico 229 MB | `bench/export.ts --target local` |

### Adelanto: contenedor con los límites de Render Free (`--cpus 0.1 --memory 512m`)

Es la misma imagen que irá a la nube, sobre el Postgres local. Insumo para D-05 y para entender qué buscar en E1; **no reemplaza a E1**.

| Medición | Valor | Fuente |
|---|---|---|
| Arranque de la app (hasta escuchar el puerto) | 8,9 s → 7,3 s con `pdfkit` diferido | log `listening.bootMs` |
| Costo de importar módulos con 0,1 CPU | `better-auth` 4,8 s · `pdfkit` 2,1 s · `jose` 0,4 s · `xlsx` 0,3 s · `pg` 0,3 s · `hono` 0,2 s | `docker run --cpus 0.1 … import()` |
| Búsqueda bajo importación, todo en el hilo principal | p95 antes 331 ms → **13 729 ms durante el parseo**, 2 timeouts | `bench/load.ts --mode inline` (`raw/local/e1_load.csv`) |
| Lo mismo con `PARSE_IN_WORKER=1` + `worker_thread` | p95 durante el parseo **1 474 ms**, 0 errores | `bench/load.ts --mode worker_thread` |
| Fases de la importación de 4 380 filas en el hilo principal | parseo 8,1 s · COPY 4,5 s · clasificación 0,2 s · aplicación 3,3 s | `import_batch.stats` |

### Adelanto E7: almacenamiento con 20 000 piezas (Postgres local)

| Tabla | MB |
|---|---|
| import_staging (retenida) | 69,5 |
| piece | 62,8 |
| piece_embedding (256 dims + HNSW) | 48,9 |
| audit_log | 41,1 |
| piece_identifier | 18,6 |
| import_file (Excel retenidos) | 15,8 |
| **Total de la BD** | **265,5** |

Lectura: con bge-m3 (1 024 dims) los vectores serían ~4×. Purgar staging y archivos libera ~85 MB. Neon Free: 1 GB por proyecto (<https://neon.com/pricing>, 2026-10-08); Supabase Free: 500 MB (<https://supabase.com/pricing>, 2026-10-08). La cifra que vale es el *logical size* de Neon (`bench/neon-usage.ts`).

## E1: Runtime (Render Free, y Vercel Hobby si P-05 = A; Cloud Run descartado por D-10)
_Pendiente (pasos 4 a 7 de `HUMAN_STEPS.md`)._

## E2: PostgreSQL (Neon)
_Pendiente. Proyecto creado el 2026-10-08: PostgreSQL 18.6, sin tarjeta._

## E3: Búsqueda semántica (pgvector + Workers AI)
_Pendiente (paso 4)._

## E4: Worker de medios (origen B2, D-12)
_Pendiente (A0, pasos 4 y 4b)._

## E5: Guardarraíles de costo
_No aplica (D-10). R2 quedó descartado porque pidió tarjeta (D-12). El único riesgo de cobro que queda es B2 por encima de sus franquicias, que se acota con Caps & Alerts y se verifica en el alta. Los consumos se proyectan en E7._

## E6: Respaldo y restauración (RNF-14)
_Pendiente en la nube, con destino B2 (A0, pasos 4b y 6). En local: PASA (ver arriba)._

## E7: Cuotas de BD y egress
_Pendiente (paso 6)._

## E8: Exportación y búsqueda por atributos
_Pendiente (E1 desplegado)._

## E9: Subida de fotos (B2)
_Pendiente (A0, pasos 4 y 4b)._

## Matriz final (requisito × pieza del stack)
_Se llena al cerrar E1 a E9. Una fila por requisito exigible (RNF-04, RNF-05, RNF-19, RNF-13, RNF-14, RNF-08/RF-57, RF-28, RF-42/43, RF-48/49, RF-10) y una columna por pieza del stack propuesto (`DECISIONS.md`). Cada celda lleva un número medido o una cita oficial con fecha, y ✓/✗ contra el umbral. Las alternativas descartadas se citan en `DECISIONS.md` con el motivo._
