# Decisiones

Las cifras de capas gratuitas citan la URL oficial y la fecha de consulta. Si al ejecutar un paso la doc dice otra cosa, prevalece la doc y se corrige aquí.

## Decisiones abiertas: las toma el arquitecto

| ID | Decisión | Estado | Bloquea |
|---|---|---|---|
| D-08 | Umbral de RNF-04: 3 s (ERS v2) o 5 s (catálogo) | **Abierta**. El lab reporta contra ambos | Veredicto de E1 |
| D-02 | Proveedor de embeddings | **Opciones listas** (abajo) | E3 |
| D-03 | BD alternativa a Neon | **Opciones listas** (abajo) | E2b |
| D-04 | Servicio vectorial aparte | **Opciones listas** (abajo) | E3-B |
| D-05 | Patrón de segundo plano en Cloud Run | Se decide con los datos de E1. Hay un adelanto local (abajo) | Cierre de E1 |

### D-08: Umbral de RNF-04

La ERS v2 (`internals/04.[Proyecto].ERS_MATP_Final.v2.docx`, §3.2.1) dice **"en menos de 3 segundos"**. El catálogo consolidado (`internals/Museo.CatalogoRequisitosConsolidado.vFinal.xlsx`, hoja "Requisitos no funcionales") y `AGENTS.md` dicen **5 s**. Hasta que el grupo lo cierre, cada tabla de E1 muestra el p95 con un ✓/✗ para los dos umbrales (`bench/lib/scenarios.ts`, `THRESHOLDS_MS`). Al cerrarlo hay que corregir el documento que quede mal.

### D-02: Proveedor de embeddings (consultado el 2026-10-08)

Datos que pesan: el texto a embeber de las 20 000 piezas suma ≈ **0,92 M tokens** (medido con `embed-build`: ~46 tokens por pieza). Groq **no ofrece embeddings** (lista de modelos en <https://console.groq.com/docs/models>, consultada el 2026-10-08), así que hace falta otro proveedor sí o sí.

| Opción | Capa gratuita | Tradeoff |
|---|---|---|
| **A. Cloudflare Workers AI**, `@cf/baai/bge-m3` (multilingüe, 1 024 dims) | 10 000 neuronas/día; bge-m3 cuesta 1 075 neuronas por M de tokens, o sea ≈ 9 M tokens/día. Al pasarse **falla, no cobra** (<https://developers.cloudflare.com/workers-ai/platform/pricing/>, actualizada el 2026-10-01) | Misma cuenta que R2 y el Worker: un proveedor menos. Cloudflare **no entrena** con el contenido (<https://developers.cloudflare.com/workers-ai/platform/privacy/>). Una reindexación completa usa ~10 % de la cuota diaria. Contras: 1 024 dims fijas, y medido en local, 256 dims ocupan 49 MB con HNSW; 1 024 dims ≈ 4× (ver E7, frente a los 500 MB de Supabase). Además lo descarta para Vectorize (ver D-04) |
| B. **Google Gemini API**, `gemini-embedding-2` (128–3 072 dims, Matryoshka) | Gratis en la capa gratuita (<https://ai.google.dev/gemini-api/docs/pricing>) | Dimensiones ajustables (768 recomendado; 128–250 caben en Vectorize). **En la capa gratuita, Google declara "Used to improve our products: Yes"**, lo que choca con RNF-18 en cuanto haya datos reales. La capa de pago exige facturación |
| C. **Jina AI** (`jina-embeddings-v3` o `v5-text-small`, Matryoshka hasta 32 dims) | Tokens gratis al crear la clave: **la página no dice cuántos**. 100 RPM / 100K TPM (<https://jina.ai/embeddings/>) | No entrena con lo que recibe. Pero la cuota gratuita parece una asignación única, no mensual: no sirve como costo cero sostenido. Hay que verificarlo al crear la clave |

Mi lectura: A es la única con cuota renovable, sin cobro por exceso y sin entrenamiento, pero sus 1 024 dims encarecen el almacenamiento y cierran Vectorize. La decisión es tuya. El código ya tiene los tres adaptadores más uno `fake` (`api/src/embeddings/index.ts`).

### D-03: BD alternativa (una sola, con comportamiento opuesto a Neon; consultado el 2026-10-08)

Neon Free: 1 GB por proyecto, 100 CU-horas/mes por proyecto, 5 GB/mes de transferencia, **escala a cero a los 5 min (no se puede desactivar)**. Si se agota el cómputo o la transferencia, la BD queda suspendida hasta el mes siguiente (<https://neon.com/pricing>, <https://neon.com/docs/introduction/plans>).

| Opción | Lo opuesto a Neon | Tradeoff |
|---|---|---|
| **A. Supabase Free** (región us-east-1) | Cómputo **siempre encendido**: sin arranque en frío por consulta. Pero **el proyecto se pausa tras 1 semana sin actividad** y hay que reactivarlo a mano (<https://supabase.com/pricing>) | 500 MB de BD (la mitad que Neon), 5 GB de egress, 2 proyectos, **sin respaldos**. La conexión directa es **solo IPv6** en Free, y ni Cloud Run ni Render tienen salida IPv6 por defecto: hay que ir por el pooler Supavisor, y **en modo transacción no admite prepared statements** (<https://supabase.com/docs/guides/database/connecting-to-postgres>) |
| B. **Aiven Free PostgreSQL** | Siempre encendido, sin tarjeta, sin límite de tiempo | 1 CPU, 1 GB de RAM, 1 GB de disco, `max_connections=20`. Se puede apagar por inactividad (con aviso), y **Aiven puede cambiar la nube o la región cuando quiera**, así que no hay co-ubicación garantizada (<https://aiven.io/docs/products/postgresql/concepts/pg-free-tier>) |
| ~~Render Postgres Free~~ | — | **Descartada**: expira a los 30 días (<https://render.com/docs/free>) |

Mi lectura: A es la que de verdad tiene el comportamiento opuesto y está co-ubicable, y su riesgo principal (la pausa semanal) se documenta como riesgo. `bench/db.ts` y `npm run check-extensions -w api` ya sirven para la alternativa (`--db alt`, `ALT_DATABASE_URL*`).

### D-04: Servicio vectorial aparte (consultado el 2026-10-08)

| Opción | Capa gratuita | Tradeoff |
|---|---|---|
| **A. Upstash Vector** | 10 000 consultas + actualizaciones por día, hasta 1 536 dims, N. Virginia (AWS) (<https://upstash.com/pricing/vector>) | Co-ubicado y REST simple. La cuota diaria incluye las inserciones: reindexar 20 000 piezas puede pasarse del día (hay que verificar si un upsert por lote cuenta como 1) |
| B. **Pinecone Starter** | 2 GB, 1 M de lecturas y 2 M de escrituras/mes, 5 índices, **solo AWS us-east-1** (<https://www.pinecone.io/pricing/>) | Co-ubicado por diseño. Pinecone eliminó el archivado por inactividad en 2023 (<https://www.pinecone.io/blog/gcp-starter/>), pero **no lo pude confirmar para 2026** |
| C. **Qdrant Cloud Free** | 0,5 vCPU, 1 GB de RAM, 4 GB de disco | **Se suspende tras 1 semana sin uso y se borra a las 4 semanas** (<https://qdrant.tech/documentation/cloud/create-cluster/>). Elección de región limitada |
| D. **Cloudflare Vectorize** | 5 M de dimensiones almacenadas, 30 M consultadas/mes (<https://developers.cloudflare.com/vectorize/platform/pricing/>) | Con 20 000 piezas exige **≤ 250 dims**: no sirve con bge-m3 (D-02 A); sí con Gemini o Jina recortados. Se usa por REST desde la API (no hay binding fuera de Workers) |

Para cualquiera de ellos, el diseño del lab es el mismo: el servicio devuelve solo ids, la API reaplica permisos y bajas en Postgres (`api/src/routes/semantic.ts`) y el índice se regenera desde Postgres.

### D-05: Patrón de segundo plano (adelanto local, no reemplaza a E1)

Contenedor local con los límites de Render Free (`--cpus 0.1 --memory 512m`), 10 clientes buscando mientras se importan 4 380 filas (2026-10-08, `bench/load.ts`, datos en `results/raw/local/e1_load.csv`):

| Configuración | p95 antes | p95 durante el parseo | Errores |
|---|---|---|---|
| Todo en el hilo principal (`IMPORT_MODE=inline`) | 331 ms | **13 729 ms** | 2 timeouts |
| `PARSE_IN_WORKER=1` + `IMPORT_MODE=worker_thread` | 332 ms | **1 474 ms** | 0 |

El parseo con SheetJS bloquea el event loop: con 0,1 CPU, sacarlo del hilo principal decide si RNF-04 se cumple durante una importación. En Cloud Run, las opciones por medir son: (a) Cloud Tasks hacia `/internal/imports/:id/run`, (b) Cloud Run Jobs, (c) facturación por instancia + `worker_thread`, y el antipatrón (d) `after_response`, que solo se mide para mostrar el estrangulamiento de CPU.

## Decisiones cerradas por el arquitecto

| ID | Decisión | Fecha | Elegido |
|---|---|---|---|
| D-06 | Región | 2026-10-01 | **A. N. Virginia**: Neon `aws-us-east-1`, Cloud Run `us-east4` (Tier 1), Render Virginia |
| D-07 | Cuenta de Google para GCP | 2026-10-08 | **B. Gmail personal** con cuenta de facturación pagada (sin pedir otra prueba) |
| D-01 | Columnas del Excel a excluir o anonimizar | 2026-10-08 | **Replanteada: no aplica.** Ningún dato real sale de la máquina (ver abajo) |
| D-09 | Alcance del lab | 2026-10-08 | E3 completo (pgvector y servicio aparte), **sin medir Groq**. Se agregan E6 (obligatorio), E7, E8 y E9. Las fotos reales suman **menos de 10 GB** (P-07) |

### D-01 replanteada (2026-10-08)

Para decidir arquitectura no hacen falta los valores reales, sino la **forma** de los datos: 46 columnas, tipos mezclados, tasas de llenado, longitudes de texto, celdas multilínea y formatos de código. Por eso:

- El Excel real solo lo leen en local `tools/profile-excel`, que extrae estadísticas, y `tools/compare-profile`, que mide la fidelidad.
- Todo lo que va a la nube (Neon, la BD alternativa, los runtimes, los embeddings y el servicio vectorial) sale de `tools/synth`: datos **100 % sintéticos** generados a partir de esas estadísticas, con un vocabulario genérico y una semilla fija.
- Fidelidad medida (2026-10-08): estructura 46/46 columnas dentro de tolerancia y volumen de texto por fila de 531 caracteres frente a 523 del real (+1,5 %). El archivo pesa 2,1 MB frente a 2,2 MB.
- Desaparecen la anonimización, la revisión manual de celdas y las preguntas sobre las columnas K e I. La propuesta anterior por columna queda en el historial de git (commit `2886bd8`) y sirve más adelante para configurar la visibilidad de campos del producto (RF-57).

### D-06: Región (cerrada, se conserva la evidencia)

La regla es co-ubicar los runtimes con la BD, no con los usuarios. Render solo ofrece Oregon, Ohio, Virginia, Frankfurt y Singapur (<https://render.com/docs/regions>, consultada el 2026-10-08): una región sudamericana deja a Render lejos de la BD.

**Evidencia** (2026-10-01, desde Lima, San Isidro, AS265691): tiempo de conexión TCP a endpoints regionales de AWS, n=15 por región. Datos crudos en `results/raw/e0_rtt_lima_aws.csv`; para reproducir, `bash bench/rtt-aws.sh`.

| Región AWS | p50 | mín | máx |
|---|---|---|---|
| sa-east-1 (São Paulo) | 110 ms | 87 ms | 145 ms |
| us-east-1 (N. Virginia) | 124 ms | 106 ms | 199 ms |
| us-east-2 (Ohio) | 134 ms | 116 ms | 181 ms |
| us-west-2 (Oregón) | 156 ms | 144 ms | 233 ms |

El egress gratuito de Cloud Run es *"1 GB of outbound data transfer from North America per month"*: cuenta el origen, no el destino (<https://docs.cloud.google.com/free/docs/free-cloud-features>, actualizada el 2026-10-07, consultada el 2026-10-08).

### D-07: Cuenta de GCP (cerrada)

Hechos que siguen vigentes (<https://docs.cloud.google.com/free/docs/free-cloud-features>, consultada el 2026-10-08): la capa gratuita exige una cuenta de facturación *"Paid or Free Trial [...] active and in good standing"*. Cloud Run "gratis" **exige tarjeta y deja expuesto a cobros por exceso**: es un dato para RNF-13, y por eso importan el presupuesto con alertas (H3) y, si decides activarlo, el corte automático (E5a).

## Hallazgos para el producto (salen del lab; no son decisiones del lab)

- **El parseo de Excel debe salir del event loop** (ver D-05).
- **Arranque con 0,1 CPU** (contenedor local con los límites de Render Free, 2026-10-08): la app arranca en 7,3 s. Solo importar `better-auth` toma 4,8 s y `pdfkit` 2,1 s (este último ya se carga de forma diferida). Ese tiempo se suma al spin-up de Render, que su doc estima en "about one minute" (<https://render.com/docs/free>).
- **El hash por defecto de BetterAuth 1.7.7 es `scrypt` de `node:crypto`** (N=16384, r=16): ≈ 32 MiB de RAM por login, en el threadpool de libuv. Con 512 MB, 4 logins simultáneos ocupan ~128 MiB.
- **BetterAuth limita `/sign-in` a 3 intentos cada 10 s por IP** (regla por defecto, en memoria y por instancia). Los usuarios del museo comparten la IP pública del NAT. Además, detrás del proxy de Cloud Run o Render hay que configurar `advanced.ipAddress.ipAddressHeaders`, o BetterAuth usa un solo cubo compartido por ruta (lo avisa en el log).
- **Render Hobby incluye 5 GB/mes de ancho de banda saliente**; *"without [a payment method] Render spins down your workspace's services until the start of the next month"* (<https://render.com/docs/outbound-bandwidth>, consultada el 2026-10-08). Bajó de 100 GB en 2026.
- **Estadísticas tras cargas masivas**: sin `ANALYZE` después del `COPY`, la clasificación del lote pasó de 0,6 s a más de 30 s (timeout). Ya está corregido en el pipeline, pero aplica a cualquier carga masiva del producto.
- **Funciones SQL calificadas con esquema**: una función sin esquema dentro de una columna generada rompe la restauración con `pg_restore` (que corre con `search_path` vacío). Corregido y probado en E6.
- **Groq hoy** (<https://console.groq.com/docs/models>, consultada el 2026-10-08): `llama-3.3-70b-versatile` y `llama-3.1-8b-instant` figuran con *Enterprise pricing*. En la tabla de límites base aparecen `openai/gpt-oss-120b` y `gpt-oss-20b` (30 RPM, 1K RPD, 8K TPM, 200K TPD). No se mide (D-09), pero conviene revisarlo antes de diseñar la IA.

## Decisiones de implementación del lab: las toma el agente (una línea cada una)

- 2026-10-01: Node 22 LTS y TypeScript con `tsx` en dev y `tsc` en build. Monorepo con npm workspaces (`api`, `worker`, `tools`, `bench`).
- 2026-10-01: framework HTTP **Hono** (`@hono/node-server`), con el handler oficial de BetterAuth y compresión gzip en la app.
- 2026-10-01: driver **`pg`** (node-postgres). `pg-copy-streams` para `COPY`; prepared statements con nombre explícitos para probar el pooler.
- 2026-10-01: sin ORM. SQL plano con migraciones numeradas y un runner propio (`api/src/cli/migrate.ts`).
- 2026-10-01: Excel con **SheetJS CE 0.20.3 desde su CDN oficial**. El paquete `xlsx` de npm está congelado en 0.18.5 y tiene avisos de seguridad.
- 2026-10-01: harness propio en Node, sin instalar nada aparte (se descartó k6).
- 2026-10-01: Postgres local `pgvector/pgvector:pg17` en Docker (`docker-compose.yml`, puerto 5433; servicio `restore` en 5434 para E6).
- 2026-10-01: token de medios **JWT HS256** firmado con `jose` en la API y verificado a mano con Web Crypto en el Worker; se rechaza cualquier `alg` distinto de HS256.
- 2026-10-08: CSV crudo con esquema común `fecha_utc, run_id, experimento, objetivo, origen, region, config, metrica, muestra, valor, unidad, comando`. `run_id` apunta a `results/raw/runs/<run_id>.json`, que guarda el commit, el `/health` de cada objetivo, el origen de red y los argumentos.
- 2026-10-08: **preflight obligatorio** antes de medir: origen (ASN AS265691), commit desplegado = commit local, dataset sembrado = manifiesto, login y token de lab. Un candado impide dos corridas a la vez.
- 2026-10-08: objetivos **intercalados** (A, B, B, A…) en vez de en bloque; p95 con IC95 por bootstrap; nunca se descartan atípicos. Error = red caída o 5xx; un 404 por permisos es una respuesta válida.
- 2026-10-08: la API declara `Server-Timing` (app, db, dbconn, auth, emb, vec, cpu, bytes de BD) y `X-Instance-Id/Seq/Uptime`: el frío se clasifica con evidencia del servidor, no por la latencia.
- 2026-10-08: bytes BD→API medidos en el socket de `pg` (aproximación con TLS); la cifra oficial de egress sale de la API de Neon (`bench/neon-usage.ts`).
- 2026-10-08: importación con **lease** de 60 s y bloques de 500 filas, cada uno en una transacción. El corte se simula con `SIGKILL` dentro de la transacción del bloque N+1 (`LAB_ALLOW_CRASH=1`). El endpoint de lab `rollback` permite repetir mediciones sobre la misma base.
- 2026-10-08: el archivo de importación se guarda en Postgres (`import_file`, bytea) para que cualquier runner (Tasks o Job) lo lea sin depender de R2. Su peso se mide en E7 (purga de staging).
- 2026-10-08: `ANALYZE` explícito tras el `COPY` y al terminar el lote.
- 2026-10-08: perfil estadístico **público** commiteado en `tools/fixtures/` (sin máscaras de columnas sensibles ni conteos de señales), para que el sintético sea reproducible sin el Excel.
- 2026-10-08: tolerancias de fidelidad del sintético: |Δ llenado| ≤ 3 pp y |Δ texto| ≤ 5 pp por columna; volumen de texto por fila ±15 %.
- 2026-10-08: GCP sin SDK en la API (token del servidor de metadatos + REST para Cloud Tasks y Run Jobs): menos dependencias y menos arranque en frío.
- 2026-10-08: Cloud Run público con `--no-invoker-iam-check`, el método recomendado (<https://docs.cloud.google.com/run/docs/securing/managing-access>).
- 2026-10-08: Render **construye desde el mismo Dockerfile y el mismo commit** (autoDeploy apagado). Copiar la imagen desde Artifact Registry o GHCR genera egress con costo. `/health` reporta `GIT_SHA` en ambos.
- 2026-10-08: variables de entorno en texto plano en el runtime, no en Secret Manager, porque su capa gratuita (6 versiones activas) no alcanza. Es un **riesgo del lab**, no del producto.
- 2026-10-08: `pdfkit` se carga de forma diferida (ahorra ~2 s de arranque con 0,1 CPU).
- 2026-10-08: rate limit de BetterAuth con su configuración por defecto (realista); el bench respeta `X-Retry-After` y cuenta los 429.
- 2026-10-08: buckets R2 con pista de ubicación `enam` (este de Norteamérica), `r2.dev` desactivado y sin dominio propio.
- 2026-10-08: respaldo con `pg_dump -Fc --no-owner --no-privileges` desde un contenedor `postgres:<versión del servidor>`, porque los roles de Neon y Supabase no existen en la BD de restauración.
- 2026-10-08: adaptadores de embeddings (`cloudflare`, `gemini`, `jina`, `fake`) y de servicios vectoriales (`upstash`, `pinecone`, `qdrant`, `vectorize`) listos; se activan por variables de entorno según D-02 y D-04.
