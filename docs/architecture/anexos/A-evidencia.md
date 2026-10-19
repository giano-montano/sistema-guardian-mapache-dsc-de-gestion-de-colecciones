# Anexo A: evidencia medida

Anexo de [`../informe-laboratorio.md`](../informe-laboratorio.md). Reúne las tablas completas de cada experimento, con fecha, origen, configuración y comando, para que el informe se sostenga sin la rama `lab`. Los datos crudos (una fila por muestra) y el contexto de cada corrida (commit, `/health` de cada objetivo, origen de red y argumentos) están en la rama `lab`, commit `221cf39`:

- Tablas originales: [`results/RESULTS.md`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/221cf39/results/RESULTS.md)
- Crudos: [`results/raw/`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/tree/221cf39/results/raw)
- Comandos y criterios: [`PLAN.md`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/221cf39/PLAN.md)

**Convenciones**
- **Origen:** Lima, San Isidro (AS265691), salvo que se diga otra cosa.
- **Dataset:** `synth-20000-s42` (20 000 piezas sintéticas, 39 357 identificadores y 8 colecciones).
- **Umbral de RNF-04:** 5 s (D-08). La columna de 3 s de la ERS v2 se conserva como dato.
- **Etiqueta "local":** el mismo código contra Postgres 17 en Docker y, cuando se indica, contra B2 real. Lo local **no** cuenta como medición de nube.
- **A.8 es posterior** (2026-10-19): sus crudos están en `results/raw/e6_backup.csv`, en la punta de la rama `lab`.

## A.1 E0: RTT desde Lima a regiones de AWS (insumo de la región, D-06)

- **Fecha:** 2026-10-01.
- **Métrica:** tiempo de conexión TCP a `dynamodb.<región>.amazonaws.com`, n=15.
- **Comando:** `bash bench/rtt-aws.sh`.

| Región | p50 | mín | máx |
|---|---|---|---|
| sa-east-1 (São Paulo) | 110 ms | 87 ms | 145 ms |
| us-east-1 (N. Virginia) | 124 ms | 106 ms | 199 ms |
| us-east-2 (Ohio) | 134 ms | 116 ms | 181 ms |
| us-west-2 (Oregón) | 156 ms | 144 ms | 233 ms |

Es una aproximación del RTT de red y no mide los runtimes. La diferencia entre São Paulo y Virginia (~14 ms) no compensa separar el runtime de la BD: la regla es **co-ubicar el runtime con la BD, no con los usuarios**.

## A.2 F1: fidelidad del dataset sintético

- **Fecha:** 2026-10-08.
- **Comando:** `npm run compare-profile -w tools -- data/private/profile.json data/synth/matp-4380.profile.json`.

| Medida | Real | Sintético |
|---|---|---|
| Columnas dentro de tolerancia (Δ llenado ≤ 3 pp y Δ texto ≤ 5 pp, en valor absoluto) | — | **46/46** (8 avisos de longitud, todos en columnas categóricas cortas) |
| Volumen de texto por fila | ≈ 523 caracteres | ≈ 531 (+1,5 %) |
| Tamaño del .xlsx (4 380 filas) | 2,2 MB | 2,1 MB |

**Implicación:** el costo de parseo, el tamaño del JSONB y la mezcla de tipos representan al real. El **contenido** no, así que la calidad de la búsqueda semántica no se puede juzgar con este dataset.

## A.3 E1: runtime (Vercel Hobby y Render Free)

### Configuración

| | Vercel Hobby (elegido) | Render Free (plan B) |
|---|---|---|
| Despliegue | Proyecto `mapache-lab-api`, Fluid compute, función en `iad1` (`X-Vercel-Id: gru1::iad1::…`, con borde en São Paulo), Node 22, Build Output API | Servicio `srv-db46jtrbc2fs73aq7eeg`, Virginia, Docker (`api/Dockerfile`), 0,1 CPU y 512 MB |
| Modo de importación | `IMPORT_MODE=inline`, `PARSE_IN_WORKER=1`, `RESUME_ON_READ=1` | `IMPORT_MODE=worker_thread`, `PARSE_IN_WORKER=1`, `RESUME_ON_BOOT=1` |
| Commit | `c7e3f30` y `ec938a0` (`api/` idéntico) | `ec938a0` |
| BD | Neon Free `aws-us-east-1`, PG 18.6 | ídem |
| Fecha | 2026-10-08, ~22:30 en Lima | 2026-10-08, ~23:15 en Lima, intercalado con Vercel |

### A.3.1 Importación (RF-28, límites de 4,5 MB y 300 s)

| Runtime | Archivo | Camino | Total | Parseo | COPY | Aplicación | RSS pico |
|---|---|---|---|---|---|---|---|
| Vercel | `matp-20000.xlsx` (9,9 MB) | URL prefirmada → B2 → API | **11,4 s** | — | — | — | — |
| Vercel | `import-4380.xlsx` (n=2) | ídem | 3,6 / 3,6 s | 0,86 / 0,89 s | 0,35 / 0,33 s | 1,44 / 1,40 s | 294 MB |
| Vercel | `import-4380.xls` (n=2) | ídem | 3,7 / 4,9 s | 0,87 / 0,90 s | 0,35 / 0,35 s | 1,36 / 1,43 s | 396 MB |
| Render | `import-4380.xlsx` (n=2) | ídem, `worker_thread` | **500** / 11,1 s | — / 5,40 s | — / 1,63 s | — / 1,37 s | 181 MB |
| Render | `import-4380.xls` (n=2) | ídem | 12,0 / 12,3 s | 5,00 / 5,00 s | 1,56 / 1,43 s | 1,87 / 1,76 s | 241 MB |

- **Comandos:** `bench/setup.ts --target vercel --file data/synth/matp-20000.xlsx` y `bench/import.ts --target <vercel|render> --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 2`.
- **Crudo:** `raw/e1_import.csv`.
- **El 500 de Render:** `TypeError: terminated` de undici. La descarga del Excel desde B2 se cortó **antes de crear el lote**, así que no quedó nada a medias, y el reintento pasó.

### A.3.2 Latencia en caliente (RNF-04)

n=100 por escenario, 10 de calentamiento, Render y Vercel intercalados.

| Escenario | Render p50 | Render p95 [IC95] | Render máx | Vercel p50 | Vercel p95 [IC95] | Vercel máx | < 5 s |
|---|---|---|---|---|---|---|---|
| by-code | 132 ms | **147 ms** [140–170] | 195 ms | 237 ms | **253 ms** [246–256] | 257 ms | ✓ ambos (también < 3 s) |
| list (paginado) | 167 ms | 183 ms [176–198] | 374 ms | 268 ms | 289 ms [280–305] | 365 ms | ✓ ambos |
| attr (tesauro, CTE recursiva) | 140 ms | 154 ms [148–162] | 253 ms | 241 ms | 266 ms [258–284] | 291 ms | ✓ ambos |
| fts (`spanish`) | 132 ms | 157 ms [143–177] | 331 ms | 229 ms | 252 ms [240–271] | 362 ms | ✓ ambos |

- **Comando:** `bench/latency.ts --targets render,vercel --scenario <s> --n 100 --warmup 10`.
- **Crudo:** `raw/e1_latency.csv`.
- **Lectura:** la mayor parte es la red de Lima a Virginia (RTT ~124 ms). Vercel suma ~100 ms, probablemente por el salto por su borde de São Paulo (`gru1::iad1`). No se aisló, porque no cambia ninguna decisión.

### A.3.3 Búsqueda durante una importación (RNF-05)

10 clientes durante 120 s; a los 30 s se importan 4 380 filas.

**Vercel**

| Fase | n | p50 | p95 | máx | 5xx | Instancias |
|---|---|---|---|---|---|---|
| antes | 240 | 239 ms | 280 ms | 1 660 ms | 0 % | 3 |
| subida + staging | 22 | 234 ms | 315 ms | 333 ms | 0 % | 2 |
| uploaded | 20 | 250 ms | 319 ms | 455 ms | 0 % | 3 |
| staging | 20 | 222 ms | 331 ms | 382 ms | 0 % | 1 |
| applying | 15 | 233 ms | 248 ms | 248 ms | 0 % | 2 |
| applied | 640 | 234 ms | 258 ms | 411 ms | 0 % | 3 |

**Render** (1 instancia, importación en `worker_thread`)

| Fase | n | p50 | p95 | máx | 5xx | 4xx |
|---|---|---|---|---|---|---|
| antes | 261 | 134 ms | 217 ms | 529 ms | 0 % | 7,7 % |
| subida + staging | 18 | 131 ms | 145 ms | 145 ms | 0 % | 0 % |
| uploaded (parseo) | 34 | 595 ms | **2 555 ms** | 2 557 ms | 0 % | 11,8 % |
| staging | 83 | 371 ms | 562 ms | 691 ms | 0 % | 7,2 % |
| applying | 37 | 136 ms | 335 ms | 395 ms | 0 % | 2,7 % |
| applied | 582 | 131 ms | 150 ms | 414 ms | 0 % | 6,2 % |

- **Comando:** `bench/load.ts --target <vercel|render> --clients 10 --duration 120 --import data/synth/import-4380.xlsx --import-at 30`.
- **Crudo:** `raw/e1_load.csv`.
- **Lotes verificados:** 9/9 bloques, 4 380 filas e invariantes OK en ambos runtimes.
- **Los 4xx son esperados:** son denegaciones por permiso de colección (RNF-08).
- **Fluid compute** repartió la carga en 1 a 3 instancias.
- **Render pasa, pero con poco margen:** con 0,1 CPU, el parseo sube el p95 a 2,6 s aunque corra en `worker_thread`. Pasa los 3 s de la ERS v2 por poco.

### A.3.4 Frío provocado

Neon se suspende por su API. Con `--runtime-cold`, además, se despliega una función nueva (Vercel) o se reinicia la instancia (Render).

| Caso | n | by-code de punta a punta | Primera sesión (`/health` + by-code) | `/health` TTFB |
|---|---|---|---|---|
| Vercel: Neon apagado, función caliente | 3 | 1 922 / 1 955 / 1 922 ms | 2 332 / 2 362 / 2 313 ms | 390 a 408 ms |
| Vercel: Neon apagado + función nueva | 2 | 2 121 / 1 538 ms | **2 707** / 2 144 ms | 580 / 597 ms |
| Render: Neon apagado, instancia caliente | 3 | 954 / 899 / 1 072 ms | 1 094 / 1 029 / 1 205 ms | 129 a 138 ms |
| Render: Neon apagado + instancia nueva | 2 | 1 116 / 1 040 ms | **1 258** / 1 174 ms | 133 / 141 ms |
| Render: spin-up tras 15 min sin tráfico | — | *"about one minute"* (<https://render.com/docs/free>, 2026-10-08): **se cita, no se mide** | — | — |

- **Comandos:** `bench/cold-forced.ts --targets <vercel|render> --count 3` y `--count 2 --runtime-cold`.
- **Crudo:** `raw/e1_cold.csv`.
- **Despertar de Neon:** en Vercel suma ~1,3 s del lado del servidor (`app` 1,5 s frente a ~5 ms en caliente); en Render, de 0,8 a 1,0 s.
- **El `restart` de Render es sin corte:** la instancia vieja responde hasta que la nueva pasa el health check (~13 s).

### A.3.5 CPU activa frente a las 4 h/mes de Vercel Hobby

- **Medida:** el segmento `cpu` de `Server-Timing` (`process.cpuUsage`), en serie.
- **Comando:** `bench/cpu-sample.ts --target vercel --n 20`.

| Operación | CPU (mediana) |
|---|---|
| Login (scrypt de BetterAuth) | 124 ms |
| by-code, list, attr, fts, combined, ficha | 4 a 6 ms |
| Importación de 4 380 filas (staging + aplicación) | ~1,0 s |
| Exportación de 20 000 piezas (.xlsx; cota con el tiempo total) | ≤ 3 s |
| Arranque de una instancia nueva (cota con `bootMs`, tiempo total) | ≤ 1,2 s |

**Proyección** con `bench/usage-model.json`: 7 usuarios, 22 días y 115 consultas por usuario y día, más supuestos holgados (2 logins por usuario y día, 4 importaciones, 20 exportaciones y 3 arranques en frío por usuario y día):

17 710 consultas × 5 ms ≈ 89 s · 308 logins × 0,124 s ≈ 38 s · importaciones ≈ 4 s · exportaciones ≈ 60 s · 462 arranques × 1,2 s ≈ 554 s → **≈ 12 min/mes ≈ 5 % de 240 min**.

Domina el arranque en frío, que se contó como tiempo de pared, así que la cifra es una cota superior.

## A.4 E2: PostgreSQL en Neon

- **Fecha:** 2026-10-08. Neon Free, `aws-us-east-1`, PostgreSQL 18.6, sin tarjeta.
- **Filtro excluyente: PASA.**
  - Transacciones, JSONB + GIN, FTS `spanish` y CTE recursivas.
  - `pg_trgm` 1.6 y `unaccent` 1.1.
  - Además, `vector` 0.8.6 con HNSW.
- **Comando:** `api/src/cli/check-extensions.ts --csv results/raw/e2_extensions.csv --target neon`.
- **Frío:** ver A.3.4. Suma de 0,8 a 1,5 s al primer request y no reabre la elección de Neon.

## A.5 E7: almacenamiento y cuotas

| Medida | Valor | Fuente |
|---|---|---|
| BD en Neon con 20 000 piezas, sin embeddings | 166,6 MB | `pg_database_size`, `bench/setup.ts` |
| Vectores de 256 dims + HNSW (local) | 48,9 MB | Postgres local |
| Proyección con bge-m3 (1 024 dims) | ≈ 360 MB de 1 GB (≈ 260 MB con `halfvec`) | 166,6 + ~4 × 48,9 |
| Cómputo de Neon | Modelo: ≤ 78 CU-h de 100 en el peor caso (12 h × 26 días × 0,25 CU). La API de consumo no reflejó la sesión | `bench/neon-usage.ts` |
| Transferencia de Vercel | Unos KB por consulta y ≤ 5,2 MB por exportación, frente a 100 GB/mes | E8 |

Desglose local con 20 000 piezas (Postgres 17, 256 dims):

| Tabla | MB |
|---|---|
| import_staging (retenida) | 69,5 |
| piece | 62,8 |
| piece_embedding (256 dims + HNSW) | 48,9 |
| audit_log | 41,1 |
| piece_identifier | 18,6 |
| import_file (Excel retenidos) | 15,8 |
| **Total** | **265,5** |

Purgar el staging y los archivos libera ~85 MB.

## A.6 E8: exportación (RF-45, RF-48, RF-49)

| Runtime | Formato (20 000 piezas, streaming) | n | Tiempo | Tamaño | RSS pico |
|---|---|---|---|---|---|
| Vercel | CSV | 2 | 0,9 / 0,9 s | 5,2 MB | 297 MB |
| Vercel | .xlsx | 2 | 3,2 / 2,8 s | 4,5 MB | 428 MB |
| Vercel | PDF | 2 | 2,7 / 2,1 s | 0,6 MB | 410 MB |
| Render | CSV | 2 | 4,9 / 4,9 s | 5,2 MB | 183 MB |
| Render | .xlsx | 2 | 13,9 / 12,9 s | 4,5 MB | 240 MB |
| Render | PDF | 2 | 18,7 / 14,3 s | 0,6 MB | 224 MB |

- **Comando:** `bench/export.ts --target <vercel|render> --repeat 2`.
- **Crudo:** `raw/e8_export.csv`.
- **Límite de respuesta de Vercel:** el streaming lo pasa (el CSV de 5,2 MB responde 200).
- **Render:** la instancia no se reinició en ninguna de las 6 corridas (`instance_restarted=0`).
- **Búsqueda por atributos (RF-42/43):** está en A.3.2 (attr y fts).

## A.7 Validaciones locales (mismo código; no son mediciones de nube)

Fecha: 2026-10-08. Origen: Lima → localhost. Crudos en `results/raw/local/`.

| Prueba | Resultado | Comando |
|---|---|---|
| Siembra de 20 000 piezas | 9,0 s, 8 colecciones, 39 357 identificadores | `bench/setup.ts --target local` |
| Latencia (n=40) | by-code p95 9 ms · list 49 ms · attr 22 ms · fts 18 ms · **semántica (pgvector, 256 dims) 13 ms** | `bench/latency.ts --target local` |
| **RNF-19:** corte con `SIGKILL` dentro del bloque 3 de 9 | Tras el corte: 2/9 bloques y 1 000 filas, nada del bloque 3. Se retomó al vencer el lease (y, en modo Vercel, al consultar el lote). Invariantes OK | `bench/resilience.ts --target local --mode inline --crash-after 2` |
| **E4:** Worker de medios en `wrangler dev` contra B2 real | Lectura p50 9 ms. **Todos los casos negativos denegados** (8/8 en la corrida contra B2 real). Los casos del bench: sin token, firma alterada, vencido, de otra pieza, alcance de escritura, `alg:none`, B2 sin firma y, para E9, subida prefirmada con otro tipo u otro tamaño | `bench/media.ts --target local --synthetic 2 --thumb` |
| **E9:** subida de fotos contra B2 real | Subida prefirmada: B2 responde 403 si cambian el tipo o el tamaño firmados. Subida por el Worker en streaming (`FixedLengthStream`). Miniatura generada en el navegador y subida como objeto aparte. B2 responde a `Range` (206) e `If-None-Match` (304) | `bench/media.ts` |
| **E6:** respaldo + restauración completa | Dump de 19,9 MB; restauración en una BD vacía en 8,7 s; conteos, FTS y columnas generadas OK | `infra/backup/backup.ts --local-only` + `restore-test.ts` |
| E8: exportación de 20 000 piezas | CSV 5,2 MB en 0,3 s; .xlsx 4,5 MB en 1,1 s; PDF en 1,4 s; RSS pico 229 MB | `bench/export.ts --target local` |

### A.7.1 Contenedor con los límites de Render Free (`--cpus 0.1 --memory 512m`, insumo de D-05)

| Medición | Valor |
|---|---|
| Arranque de la app hasta escuchar el puerto | 8,9 s → **7,3 s** con `pdfkit` diferido |
| Costo de importar cada módulo con 0,1 CPU | `better-auth` 4,8 s · `pdfkit` 2,1 s · `jose` 0,4 s · `xlsx` 0,3 s · `pg` 0,3 s · `hono` 0,2 s |
| Búsqueda durante una importación, **todo en el hilo principal** | p95 de 331 ms antes → **13 729 ms durante el parseo**, 2 timeouts |
| Lo mismo con `PARSE_IN_WORKER=1` + `worker_thread` | p95 durante el parseo **1 474 ms**, 0 errores |
| Fases de la importación de 4 380 filas (hilo principal) | parseo 8,1 s · COPY 4,5 s · clasificación 0,2 s · aplicación 3,3 s |

**Conclusión:** el parseo de Excel con SheetJS bloquea el event loop. Con CPU escasa, sacarlo del hilo principal es lo que decide si RNF-04 se cumple durante una importación.

## A.8 E6 con datos de la nube: respaldo y restauración (RNF-14)

Fecha: 2026-10-19. Origen: la PC del arquitecto en Lima, por script; no desde GitHub Actions. BD: Neon `aws-us-east-1`, PostgreSQL 18.6, con el dataset de la convención. Destino: el bucket de respaldos de B2 (`us-east-005`).

| Paso | Resultado | Comando |
|---|---|---|
| Dump (`pg_dump -Fc` desde `postgres:18`, conexión directa) | 18,2 MB. 44,3 s en la primera corrida (probablemente incluye bajar la imagen) y 23,5 s en la segunda | `infra/backup/backup.ts` |
| Subida a `pg/daily/` | 2,1 s | ídem |
| Restauración completa en una BD vacía, `pg_restore` 17.11 | 4,6 s. 20 000 piezas, 39 357 identificadores, ningún `search_tsv` nulo, 4 225 resultados de FTS e inserción posterior OK. **PASA** | `infra/backup/restore-test.ts --latest` |
| Lo mismo con `pg_restore` 18.6 | 5,4 s; ídem. **PASA** | ídem, con el servicio `restore` en `pgvector/pgvector:pg18` |

**Conclusión:** la cadena dump de Neon → B2 → restauración funciona con los datos de la nube. Lo que queda sin probar es el disparo programado desde Actions, con sus secretos. El servicio de restauración quedó en PostgreSQL 18: la 17 leyó este dump, pero no está garantizado.
