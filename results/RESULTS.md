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

## Alcance recortado (2026-10-08, arquitecto)

El lab solo mide en la nube lo que puede cambiar una decisión, es decir, el runtime (D-11). Lo demás queda **validado en local con el mismo código y contra B2 real**, o respaldado por la documentación, y se declara así en la matriz:
- E3 (semántica) en la nube: está fuera del núcleo. pgvector 0.8.6 + HNSW está disponible en Neon (E2), y el tamaño se proyecta en E7.
- E4/E9 (Worker de medios y fotos) en la nube: en local con `wrangler dev` + B2 pasaron 8/8 casos negativos, la subida prefirmada y por el Worker, y la miniatura (handoff-3).
- E6 en la nube: pasa en local. Según el arquitecto, *"subir un respaldo tiene muchas más formas de poderse realizar y gratis"*: `pg_dump` sirve con cualquier destino, así que el destino no condiciona el stack.
- RNF-19 en Vercel: se validó en local con el mismo modo (`RESUME_ON_BOOT=0`, retoma al consultar).

## E1: Runtime (Vercel Hobby y Render Free; Cloud Run descartado por D-10)

- **Fecha:** 2026-10-08, ~22:30 en Lima (2026-10-09 03:2x UTC) · **Origen:** Lima, San Isidro (AS265691), `preflight` OK
- **Vercel:** Hobby sin tarjeta, proyecto `mapache-lab-api`, Fluid compute, función en `iad1` (`X-Vercel-Id: gru1::iad1::…`, con borde en São Paulo), Node 22, commit `c7e3f30`, `IMPORT_MODE=inline` + `PARSE_IN_WORKER=1`. La API aceptó `resourceConfig` (`fluid: true`, `functionDefaultRegions: ["iad1"]`) sin cambios.
- **Dataset:** `synth-20000-s42` (20 000 piezas, 39 357 identificadores, 8 colecciones) en Neon `aws-us-east-1`.
- **Render:** _pendiente: su GitHub App no tiene acceso al repo privado (`HUMAN_STEPS.md`)._

### Siembra e importación (RF-28, límites de 4,5 MB y 300 s)

| Archivo | Camino | Total | Parseo | COPY | Aplicación | CPU (staging) | RSS pico |
|---|---|---|---|---|---|---|---|
| `matp-20000.xlsx` (9,9 MB, por encima de 4,5 MB) | URL prefirmada → B2 → API | **11,4 s** | — | — | — | — | — |
| `import-4380.xlsx` (n=2) | ídem | 3,6 / 3,6 s | 0,86 / 0,89 s | 0,35 / 0,33 s | 1,44 / 1,40 s | 0,95 / 0,95 s | 294 MB |
| `import-4380.xls` (n=2) | ídem | 3,7 / 4,9 s | 0,87 / 0,90 s | 0,35 / 0,35 s | 1,36 / 1,43 s | 1,00 / 1,03 s | 396 MB |

Comandos: `bench/setup.ts --target vercel --file data/synth/matp-20000.xlsx` y `bench/import.ts --target vercel --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 2`. Crudo: `raw/e1_import.csv`.
Lectura: el Excel de 20 000 filas se importa en un 4 % del tope de 300 s. Con 1 vCPU, el parseo es ~9× más rápido que en el contenedor con los límites de Render (8,1 s, sección local).

### Latencia en caliente (RNF-04, n=100, 10 de calentamiento)

| Escenario | p50 | p95 [IC95] | máx | RNF-04 (5 s) |
|---|---|---|---|---|
| by-code | 231 ms | **260 ms** [241–284] | 376 ms | ✓ (también < 3 s) |
| list (paginado) | 265 ms | 282 ms [278–315] | 387 ms | ✓ |
| attr (tesauro, CTE recursiva) | 246 ms | 265 ms [257–289] | 324 ms | ✓ |
| fts (`spanish`) | 239 ms | 259 ms [252–270] | 319 ms | ✓ |

Comando: `bench/latency.ts --targets vercel --scenario <s> --n 100 --warmup 10`. Crudo: `raw/e1_latency.csv`. La mayor parte es red Lima → `iad1` (RTT ~124 ms, E0).

### Búsqueda bajo importación (RNF-05: 10 clientes, importación de 4 380 filas a los 30 s, 120 s)

| Fase | n | p50 | p95 | máx | 5xx | Instancias | RNF-04 |
|---|---|---|---|---|---|---|---|
| antes | 240 | 239 ms | 280 ms | 1 660 ms | 0 % | 3 | ✓ |
| subida + staging | 22 | 234 ms | 315 ms | 333 ms | 0 % | 2 | ✓ |
| uploaded | 20 | 250 ms | 319 ms | 455 ms | 0 % | 3 | ✓ |
| staging | 20 | 222 ms | 331 ms | 382 ms | 0 % | 1 | ✓ |
| applying | 15 | 233 ms | 248 ms | 248 ms | 0 % | 2 | ✓ |
| applied | 640 | 234 ms | 258 ms | 411 ms | 0 % | 3 | ✓ |

Comando: `bench/load.ts --target vercel --clients 10 --duration 120 --import data/synth/import-4380.xlsx --import-at 30`. Crudo: `raw/e1_load.csv`. Lote verificado: 9/9 bloques, 4 380 filas, invariantes OK. Los 4xx (5 a 8 %) son denegaciones por permiso de colección (RNF-08), que es lo esperado. Fluid repartió la carga en 1 a 3 instancias, y la importación no degradó las búsquedas, a diferencia de las 0,1 CPU de Render, donde el p95 subió a 1,5 s incluso con `worker_thread`.

### Frío provocado (Neon suspendido por API; con `--runtime-cold`, además un despliegue nuevo)

| Caso | n | by-code de punta a punta | Primera sesión (login + by-code) | `/health` TTFB |
|---|---|---|---|---|
| Neon apagado, función caliente | 3 | 1 922 / 1 955 / 1 922 ms | 2 332 / 2 362 / 2 313 ms | 390 a 408 ms |
| Neon apagado + función nueva | 2 | 2 121 / 1 538 ms | 2 707 / 2 144 ms | 580 / 597 ms |

Comandos: `bench/cold-forced.ts --targets vercel --count 3` y `--count 2 --runtime-cold`. Crudo: `raw/e1_cold.csv`. El despertar de Neon suma ~1,3 s del lado del servidor (`app` 1,5 s frente a ~5 ms en caliente). **Peor caso medido: 2,7 s, por debajo de 5 s y de 3 s.**

### CPU activa frente a 4 h/mes de Vercel Hobby (<https://vercel.com/docs/plans/hobby>, 2026-10-08)

Medida con `cpu` de `Server-Timing` (`process.cpuUsage`), de forma secuencial: `npx tsx bench/cpu-sample.ts --target vercel --n 20`.

| Operación | CPU (mediana) |
|---|---|
| Login (scrypt de BetterAuth) | 124 ms |
| by-code, list, attr, fts, combined, ficha | 4 a 6 ms |
| Importación de 4 380 filas (staging + aplicación) | ~1,0 s |
| Exportación de 20 000 piezas (.xlsx, cota: tiempo total) | ≤ 3 s |
| Arranque de una instancia nueva (cota: `bootMs`, tiempo total) | ≤ 1,2 s |

Proyección mensual con `bench/usage-model.json` (7 usuarios, 22 días, 115 consultas por usuario y día) más supuestos holgados: 2 logins por usuario y día, 4 importaciones, 20 exportaciones y 3 arranques en frío por usuario y día:
17 710 consultas × 5 ms ≈ 89 s · 308 logins × 0,124 s ≈ 38 s · importaciones ≈ 4 s · exportaciones ≈ 60 s · 462 arranques × 1,2 s ≈ 554 s → **≈ 12 min/mes ≈ 5 % de 240 min** (umbral de D-11: 50 %). El arranque en frío domina, y está contado como tiempo de pared, así que es una cota superior.

## E2: PostgreSQL (Neon)

- **Fecha:** 2026-10-08 · Neon Free, `aws-us-east-1`, PostgreSQL 18.6, sin tarjeta.
- **Filtro excluyente: PASA.** Transacciones, JSONB + GIN, `pg_trgm` 1.6, `unaccent` 1.1, FTS `spanish` y CTE recursivas. Además, `vector` 0.8.6 con HNSW (desempate para D-04). Comando: `api/src/cli/check-extensions.ts --csv results/raw/e2_extensions.csv --target neon`.
- **Frío de Neon:** ver E1. Suma ~1,3 s al primer request y deja el total en 1,5 a 2,7 s: **no reabre D-03**, así que E2b (Supabase) no se corre.

## E3: Búsqueda semántica (pgvector + Workers AI)
_No se mide en la nube (alcance recortado). En local: 13 ms (256 dims). pgvector está disponible en Neon (E2)._

## E4: Worker de medios (origen B2, D-12)
_No se despliega en el lab (alcance recortado). Validado con `wrangler dev` contra B2 real: 8/8 casos negativos denegados, lectura OK (handoff-3)._

## E5: Guardarraíles de costo
_No aplica (D-10). R2 quedó descartado porque pidió tarjeta (D-12). El único riesgo de cobro que queda es B2 por encima de sus franquicias, y la API lo acota con su tope de 8 GB (D-12). Los consumos se proyectan en E7._

## E6: Respaldo y restauración (RNF-14)
_En la nube no se corre, por decisión del arquitecto (alcance recortado). En local: PASA (dump de 19,9 MB, restauración en 8,7 s). El workflow de GitHub Actions ya está en `main`, sin secretos cargados._

## E7: Cuotas de BD y egress

- **BD con 20 000 piezas en Neon (sin embeddings):** 166,6 MB (`pg_database_size`, `bench/setup.ts`). Con bge-m3 de 1 024 dims, sumar ~4× los 48,9 MB medidos en local con 256 dims (≈ 195 MB): **≈ 360 MB de 1 GB** (<https://neon.com/pricing>, 2026-10-08). Con `halfvec`, ≈ 260 MB.
- **Cómputo de Neon:** la API de consumo todavía no refleja la sesión (`bench/neon-usage.ts`, snapshots `antes-E1` y `despues-E1-vercel`). Queda el modelo: ≤ 78 CU-h de 100 en el peor caso (DECISIONS).
- **Transferencia de Vercel:** 100 GB/mes en Hobby. Una consulta pesa unos KB y una exportación ≤ 5,2 MB: queda órdenes de magnitud por debajo.

## E8: Exportación y búsqueda por atributos

| Formato (20 000 piezas, Vercel) | n | Tiempo | Tamaño | RSS pico |
|---|---|---|---|---|
| CSV (stream) | 2 | 0,9 / 0,9 s | 5,2 MB | 297 MB |
| .xlsx (stream) | 2 | 3,2 / 2,8 s | 4,5 MB | 428 MB |
| PDF (stream) | 2 | 2,7 / 2,1 s | 0,6 MB | 410 MB |

Comando: `bench/export.ts --target vercel --repeat 2`. Crudo: `raw/e8_export.csv`. **El streaming pasa el límite de 4,5 MB de respuesta de Vercel** (el CSV de 5,2 MB responde 200), y el pico de memoria (428 MB) ocupa un 21 % de los 2 GB. La búsqueda por atributos (CTE recursiva) y por FTS está en la latencia de E1: p95 de 265 y 259 ms.

## E9: Subida de fotos (B2)
_No se mide en la nube (alcance recortado). Validado en local contra B2 real: subida prefirmada (B2 rechaza con 403 otro tipo u otro tamaño), subida por el Worker y miniatura en el navegador (handoff-3)._

## Matriz final (requisito × pieza del stack)
_Se llena al cerrar E1 a E9. Una fila por requisito exigible (RNF-04, RNF-05, RNF-19, RNF-13, RNF-14, RNF-08/RF-57, RF-28, RF-42/43, RF-48/49, RF-10) y una columna por pieza del stack propuesto (`DECISIONS.md`). Cada celda lleva un número medido o una cita oficial con fecha, y ✓/✗ contra el umbral. Las alternativas descartadas se citan en `DECISIONS.md` con el motivo._
