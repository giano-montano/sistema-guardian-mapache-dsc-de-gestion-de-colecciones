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
- E6 en la nube: el workflow de Actions no corrió (sin secretos). El 2026-10-19 se corrió la misma cadena por script desde Lima: dump de Neon → B2 → restauración completa, y **PASA** (ver E6). Según el arquitecto, *"subir un respaldo tiene muchas más formas de poderse realizar y gratis"*: `pg_dump` sirve con cualquier destino, así que el destino no condiciona el stack.
- RNF-19 en Vercel: se validó en local con el mismo modo (`RESUME_ON_BOOT=0`, retoma al consultar).

## E1: Runtime (Vercel Hobby y Render Free; Cloud Run descartado por D-10)

- **Fecha:** 2026-10-08, ~22:30 en Lima (2026-10-09 03:2x UTC) · **Origen:** Lima, San Isidro (AS265691), `preflight` OK
- **Vercel:** Hobby sin tarjeta, proyecto `mapache-lab-api`, Fluid compute, función en `iad1` (`X-Vercel-Id: gru1::iad1::…`, con borde en São Paulo), Node 22, commit `c7e3f30`, `IMPORT_MODE=inline` + `PARSE_IN_WORKER=1`. La API aceptó `resourceConfig` (`fluid: true`, `functionDefaultRegions: ["iad1"]`) sin cambios.
- **Dataset:** `synth-20000-s42` (20 000 piezas, 39 357 identificadores, 8 colecciones) en Neon `aws-us-east-1`.
- **Render:** Free sin tarjeta, servicio `mapache-lab-api` (`srv-db46jtrbc2fs73aq7eeg`), región Virginia, Docker (`api/Dockerfile`), 0,1 CPU y 512 MB, `IMPORT_MODE=worker_thread` + `PARSE_IN_WORKER=1`. Se midió el 2026-10-08 a las ~23:15 en Lima (2026-10-09 04:15 a 04:29 UTC), con los dos runtimes en el commit `ec938a0` (`api/` sin cambios desde `c7e3f30`) y `preflight` OK en ambos. Las latencias se corrieron intercaladas con Vercel.

### Siembra e importación (RF-28, límites de 4,5 MB y 300 s)

| Archivo | Camino | Total | Parseo | COPY | Aplicación | CPU (staging) | RSS pico |
|---|---|---|---|---|---|---|---|
| `matp-20000.xlsx` (9,9 MB, por encima de 4,5 MB) | URL prefirmada → B2 → API | **11,4 s** | — | — | — | — | — |
| `import-4380.xlsx` (n=2) | ídem | 3,6 / 3,6 s | 0,86 / 0,89 s | 0,35 / 0,33 s | 1,44 / 1,40 s | 0,95 / 0,95 s | 294 MB |
| `import-4380.xls` (n=2) | ídem | 3,7 / 4,9 s | 0,87 / 0,90 s | 0,35 / 0,35 s | 1,36 / 1,43 s | 1,00 / 1,03 s | 396 MB |
| **Render** `import-4380.xlsx` (n=2) | ídem, `worker_thread` | **500** / 11,1 s | — / 5,40 s | — / 1,63 s | — / 1,37 s | — | 181 MB |
| **Render** `import-4380.xls` (n=2) | ídem | 12,0 / 12,3 s | 5,00 / 5,00 s | 1,56 / 1,43 s | 1,87 / 1,76 s | — | 241 MB |

Comandos: `bench/setup.ts --target vercel --file data/synth/matp-20000.xlsx` y `bench/import.ts --target <vercel|render> --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 2`. Crudo: `raw/e1_import.csv`.
Lectura: en Vercel, el Excel de 20 000 filas se importa en un 4 % del tope de 300 s. Con 1 vCPU, el parseo es ~6× más rápido que con las 0,1 CPU de Render (0,9 s contra 5,0 a 5,4 s).
**El 500 de Render** (`TypeError: terminated` de undici, según el log de Render) ocurrió al leer el Excel desde B2: la conexión se cortó a mitad de la descarga. Eso pasó **antes de crear el lote**, así que no quedó nada a medias, y el reintento pasó. Es un hallazgo para el producto (reintentar esa lectura) y no cambia ninguna decisión.

### Latencia en caliente (RNF-04, n=100, 10 de calentamiento, Render y Vercel intercalados)

| Escenario | Render p50 | Render p95 [IC95] | Render máx | Vercel p50 | Vercel p95 [IC95] | Vercel máx | RNF-04 (5 s) |
|---|---|---|---|---|---|---|---|
| by-code | 132 ms | **147 ms** [140–170] | 195 ms | 237 ms | **253 ms** [246–256] | 257 ms | ✓ ambos (también < 3 s) |
| list (paginado) | 167 ms | 183 ms [176–198] | 374 ms | 268 ms | 289 ms [280–305] | 365 ms | ✓ ambos |
| attr (tesauro, CTE recursiva) | 140 ms | 154 ms [148–162] | 253 ms | 241 ms | 266 ms [258–284] | 291 ms | ✓ ambos |
| fts (`spanish`) | 132 ms | 157 ms [143–177] | 331 ms | 229 ms | 252 ms [240–271] | 362 ms | ✓ ambos |

Comando: `bench/latency.ts --targets render,vercel --scenario <s> --n 100 --warmup 10` (runs `E1-latency-*-20261009T0415…0419`). Crudo: `raw/e1_latency.csv`. La corrida anterior de Vercel sola (`c7e3f30`) dio p95 de 259 a 282 ms: es la misma cifra. La mayor parte es red Lima → Virginia (RTT ~124 ms, E0). Vercel suma ~100 ms, probablemente por el salto por su borde de São Paulo (`gru1::iad1`); no se aisló porque no cambia ninguna decisión.

### Búsqueda bajo importación (RNF-05: 10 clientes, importación de 4 380 filas a los 30 s, 120 s)

| Fase | n | p50 | p95 | máx | 5xx | Instancias | RNF-04 |
|---|---|---|---|---|---|---|---|
| antes | 240 | 239 ms | 280 ms | 1 660 ms | 0 % | 3 | ✓ |
| subida + staging | 22 | 234 ms | 315 ms | 333 ms | 0 % | 2 | ✓ |
| uploaded | 20 | 250 ms | 319 ms | 455 ms | 0 % | 3 | ✓ |
| staging | 20 | 222 ms | 331 ms | 382 ms | 0 % | 1 | ✓ |
| applying | 15 | 233 ms | 248 ms | 248 ms | 0 % | 2 | ✓ |
| applied | 640 | 234 ms | 258 ms | 411 ms | 0 % | 3 | ✓ |

Comando: `bench/load.ts --target vercel --clients 10 --duration 120 --import data/synth/import-4380.xlsx --import-at 30`. Crudo: `raw/e1_load.csv`. Lote verificado: 9/9 bloques, 4 380 filas, invariantes OK. Los 4xx (5 a 8 %) son denegaciones por permiso de colección (RNF-08), que es lo esperado. Fluid repartió la carga en 1 a 3 instancias, y la importación no degradó las búsquedas.

**Render** (misma prueba, 1 instancia, importación en `worker_thread`):

| Fase | n | p50 | p95 | máx | 5xx | 4xx | RNF-04 |
|---|---|---|---|---|---|---|---|
| antes | 261 | 134 ms | 217 ms | 529 ms | 0 % | 7,7 % | ✓ |
| subida + staging | 18 | 131 ms | 145 ms | 145 ms | 0 % | 0 % | ✓ |
| uploaded (parseo) | 34 | 595 ms | **2 555 ms** | 2 557 ms | 0 % | 11,8 % | ✓ (también < 3 s) |
| staging | 83 | 371 ms | 562 ms | 691 ms | 0 % | 7,2 % | ✓ |
| applying | 37 | 136 ms | 335 ms | 395 ms | 0 % | 2,7 % | ✓ |
| applied | 582 | 131 ms | 150 ms | 414 ms | 0 % | 6,2 % | ✓ |

Comando: `bench/load.ts --target render --clients 10 --duration 120 --import data/synth/import-4380.xlsx --import-at 30` (run `E1-load-render-20261009T042031-70cf`). RSS pico de 173 MB. Lote verificado: 9/9 bloques, 4 380 filas, invariantes OK. Con 0,1 CPU, el parseo sube el p95 a 2,6 s, aunque corra en `worker_thread`. Pasa, pero sin margen frente a los 3 s de la ERS v2, y Vercel no se movió de ~330 ms.

### Frío provocado (Neon suspendido por API; con `--runtime-cold`, además un despliegue nuevo)

| Caso | n | by-code de punta a punta | Primera sesión (`/health` + by-code) | `/health` TTFB |
|---|---|---|---|---|
| **Vercel:** Neon apagado, función caliente | 3 | 1 922 / 1 955 / 1 922 ms | 2 332 / 2 362 / 2 313 ms | 390 a 408 ms |
| **Vercel:** Neon apagado + función nueva | 2 | 2 121 / 1 538 ms | 2 707 / 2 144 ms | 580 / 597 ms |
| **Render:** Neon apagado, instancia caliente | 3 | 954 / 899 / 1 072 ms | 1 094 / 1 029 / 1 205 ms | 129 a 138 ms |
| **Render:** Neon apagado + `restart` (instancia nueva) | 2 | 1 116 / 1 040 ms | 1 258 / 1 174 ms | 133 / 141 ms |
| **Render:** spin-up tras 15 min sin tráfico | — | *"about one minute"* (<https://render.com/docs/free>, 2026-10-08): **se cita, no se mide** | — | — |

Comandos: `bench/cold-forced.ts --targets <vercel|render> --count 3` y `--count 2 --runtime-cold`. Crudo: `raw/e1_cold.csv`. La columna "primera sesión" es el `first_session_ms` del CSV: `/health` más by-code con conexión nueva, y la sesión ya iniciada. En Vercel, el despertar de Neon suma ~1,3 s del lado del servidor (`app` 1,5 s frente a ~5 ms en caliente); en Render, ~0,8 a 1,0 s. **Peor caso medido: 2,7 s en Vercel y 1,3 s en Render, por debajo de 5 s y de 3 s.**
En Render, el `restart` es sin corte: la instancia vieja responde hasta que la nueva pasa el health check (~13 s). Por eso el corte de la instancia nunca lo ve el usuario. La primera corrida con `--runtime-cold` (run `…042710-076d`, `runtime_cold=0` en el CSV) midió todavía la instancia vieja y no cuenta. El script se corrigió para esperar a que cambie el `instance id` (run `…042810-b028`). Lo que en Render sí dejaría al usuario esperando es el spin-up tras dormir, y por eso necesita keep-alive.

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
_El workflow de GitHub Actions no corrió en la nube: está en `main`, sin secretos, y se desactivó el 2026-10-18. La misma cadena se corrió **por script desde Lima** el 2026-10-19, con la BD de Neon (us-east-1) y el bucket de respaldos de B2 (us-east-005). Crudos en `results/raw/e6_backup.csv`._

| Paso | Resultado | Comando |
|---|---|---|
| Dump de Neon (PostgreSQL 18.6; 20 000 piezas, 39 357 identificadores) | 18,2 MB. 44,3 s en la primera corrida (probablemente incluye bajar la imagen `postgres:18`) y 23,5 s en la segunda | `infra/backup/backup.ts` y `backup.ts --local-only` |
| Subida a B2 (`pg/daily/`) | 2,1 s | `infra/backup/backup.ts` |
| Restauración completa con `pg_restore` 17.11 | 4,6 s; conteos, FTS, columnas generadas e inserción posterior OK. **PASA** | `infra/backup/restore-test.ts --latest` |
| Lo mismo con `pg_restore` 18.6 (servicio `restore` en `pgvector/pgvector:pg18`) | 5,4 s; ídem. **PASA** | ídem |

Lectura: la cadena de RNF-14 para la BD funciona con los datos de la nube. Falta que la dispare Actions con los secretos, y eso queda para el producto. `pg_restore` 17 leyó el dump de 18, pero PostgreSQL no garantiza que una versión vieja lea dumps de una nueva, así que el servicio de restauración quedó en 18. Antes de esto, en local: dump de 19,9 MB y restauración en 8,7 s.

## E7: Cuotas de BD y egress

- **BD con 20 000 piezas en Neon (sin embeddings):** 166,6 MB (`pg_database_size`, `bench/setup.ts`). Con bge-m3 de 1 024 dims, sumar ~4× los 48,9 MB medidos en local con 256 dims (≈ 195 MB): **≈ 360 MB de 1 GB** (<https://neon.com/pricing>, 2026-10-08). Con `halfvec`, ≈ 260 MB.
- **Cómputo de Neon:** la API de consumo todavía no refleja la sesión (`bench/neon-usage.ts`, snapshots `antes-E1` y `despues-E1-vercel`). Queda el modelo: ≤ 78 CU-h de 100 en el peor caso (DECISIONS).
- **Transferencia de Vercel:** 100 GB/mes en Hobby. Una consulta pesa unos KB y una exportación ≤ 5,2 MB: queda órdenes de magnitud por debajo.
- **Render (plan B):** 5 GB/mes de ancho de banda saliente, y sin medio de pago suspende en vez de cobrar (<https://render.com/docs/outbound-bandwidth>, 2026-10-08). Las horas de instancia: 750 por workspace, de las que el keep-alive gastaría ≈ 312 (DECISIONS).

## E8: Exportación y búsqueda por atributos

| Formato (20 000 piezas, Vercel) | n | Tiempo | Tamaño | RSS pico |
|---|---|---|---|---|
| CSV (stream) | 2 | 0,9 / 0,9 s | 5,2 MB | 297 MB |
| .xlsx (stream) | 2 | 3,2 / 2,8 s | 4,5 MB | 428 MB |
| PDF (stream) | 2 | 2,7 / 2,1 s | 0,6 MB | 410 MB |
| **Render** CSV (stream) | 2 | 4,9 / 4,9 s | 5,2 MB | 183 MB |
| **Render** .xlsx (stream) | 2 | 13,9 / 12,9 s | 4,5 MB | 240 MB |
| **Render** PDF (stream) | 2 | 18,7 / 14,3 s | 0,6 MB | 224 MB |

Comando: `bench/export.ts --target <vercel|render> --repeat 2`. Crudo: `raw/e8_export.csv`. **El streaming pasa el límite de 4,5 MB de respuesta de Vercel** (el CSV de 5,2 MB responde 200), y el pico de memoria (428 MB) ocupa un 21 % de los 2 GB. En Render, el pico es de 240 MB de 512 MB y **la instancia no se reinició** (`instance_restarted=0` en las 6 corridas), pero con 0,1 CPU cada exportación tarda de 3 a 7 veces más. Las columnas ocultas se quitan en el servidor (`api/src/routes/export.ts`, `visibleColumns`). La búsqueda por atributos (CTE recursiva) y por FTS está en la latencia de E1: p95 de 265 y 259 ms.

## E9: Subida de fotos (B2)
_No se mide en la nube (alcance recortado). Validado en local contra B2 real: subida prefirmada (B2 rechaza con 403 otro tipo u otro tamaño), subida por el Worker y miniatura en el navegador (handoff-3)._

## Matriz final (requisito × pieza del stack)
Cerrada el 2026-10-08 (noche, Lima). Un número sin más es una medición en la nube desde Lima (secciones de arriba). "Local" significa el mismo código contra Postgres en Docker y, cuando dice B2, contra B2 real (alcance recortado). "—" significa que la pieza no participa en ese requisito. Las alternativas descartadas y su motivo están en `DECISIONS.md`.

| Requisito | Vercel Hobby (runtime elegido) | Render Free (plan B) | Neon Free + pgvector | B2 + Worker de medios (D2) | Respaldo (Actions + `pg_dump`) |
|---|---|---|---|---|---|
| **RNF-04** < 5 s (también < 3 s) | ✓ p95 en caliente de 252 a 289 ms; frío provocado: peor caso 2,7 s | ✓ p95 de 147 a 183 ms; frío con instancia nueva: peor caso 1,3 s. ✗ Sin keep-alive: spin-up de *"about one minute"* (cita, 2026-10-08) | ✓ el despertar suma 0,8 a 1,5 s y ya está incluido | — | — |
| **RNF-05** 10 usuarios durante una importación, 20 000 piezas | ✓ p95 ≤ 331 ms, 0 % de 5xx | ✓ p95 ≤ 2,6 s durante el parseo, 0 % de 5xx | ✓ 20 000 piezas, 39 357 identificadores | — | — |
| **RNF-19** sin datos a medias | ✓ local: corte en el bloque 3 de 9, retoma al consultar, invariantes OK | ✓ local: corte en el bloque 3 con `SIGKILL`, reanuda sola al vencer el lease (prueba en modo `inline`: mismo lease y mismos bloques). En la nube, 2 lotes con invariantes OK; el 500 por corte de B2 no creó lote | ✓ un bloque, una transacción (E2) | — | — |
| **RNF-13** sin pagos ni tarjeta | ✓ CPU ≈ 12 min/mes (5 % de 4 h); 100 GB de transferencia; pausa en vez de cobrar (<https://vercel.com/docs/plans/hobby>, 2026-10-08) | ✓ 750 h/mes (el keep-alive gastaría ≈ 312); 5 GB de ancho de banda; suspende en vez de cobrar (cita, 2026-10-08) | ✓ ≈ 360 MB proyectados de 1 GB; ≤ 78 CU-h de 100 (modelo) (<https://neon.com/pricing>, 2026-10-08) | ✓ con riesgo: 10 GB gratis, sin topes editables sin tarjeta, tope propio de 8 GB (D-12). Worker: no desplegado en el lab | ✓ ~60 de 2 000 min/mes en un repo privado (cita, 2026-10-08) |
| **RNF-14** respaldo y restauración probada | — | — | ✓ dump de Neon (PostgreSQL 18) restaurado completo en 5,4 s; conteos, FTS y columnas generadas OK (2026-10-19) | ✓ B2 como destino: subida en 2,1 s. El destino no condiciona el stack | ✓ por script desde Lima: dump de 18,2 MB. El workflow de Actions no corrió (sin secretos) |
| **RNF-08 / RF-57** autorización en el servidor | ✓ de 5 a 8 % de 4xx bajo carga: denegaciones por permiso de colección | ✓ ídem (2,7 a 11,8 %) | — | ✓ local con B2 real: 8/8 casos negativos denegados | — |
| **RF-28** importar .xlsx y .xls | ✓ .xlsx 3,6 s, .xls 3,7 a 4,9 s (4 380 filas); 20 000 filas (9,9 MB) en 11,4 s | ✓ .xlsx 11,1 s, .xls 12,0 a 12,3 s; 1 de 4 intentos dio 500 por corte de lectura en B2 (hallazgo) | ✓ `COPY` + JSONB | ✓ subida prefirmada: salva el límite de 4,5 MB de Vercel | — |
| **RF-42 / RF-43** atributos, tesauro y filtros | ✓ p95: attr 266 ms, fts 252 ms | ✓ p95: attr 154 ms, fts 157 ms | ✓ CTE recursivas, FTS `spanish`, `pg_trgm`, `unaccent` y JSONB + GIN (E2) | — | — |
| **RF-48 / RF-49** exportar a Excel y PDF | ✓ 20 000 piezas: CSV 0,9 s, .xlsx ≤ 3,2 s, PDF ≤ 2,7 s; RSS ≤ 428 MB de 2 GB; streaming por encima de 4,5 MB | ✓ CSV 4,9 s, .xlsx ≤ 13,9 s, PDF ≤ 18,7 s; RSS ≤ 240 MB de 512 MB; sin reinicios | — | — | — |
| **RF-10 / RNF-12** varias fotos por pieza | — | — | ✓ la BD guarda solo referencias (`media_object`) | ✓ local con B2 real: subida prefirmada (403 si cambian el tipo o el tamaño), subida por el Worker y miniatura en el navegador; ~4 a 4,5 GB hoy de 10 GB (P-06) | — |

**Lectura:** las dos opciones de runtime cumplen todo lo exigible. Vercel gana sin keep-alive y con 10 veces la CPU: la importación no mueve la búsqueda (p95 de 331 ms contra 2,6 s) y exporta de 3 a 7 veces más rápido. Render gana ~100 ms en caliente y en el frío de Neon, pero eso no cambia el veredicto con un umbral de 5 s, y sin keep-alive incumple RNF-04 tras 15 minutos sin uso.
