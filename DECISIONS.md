# Decisiones

Las cifras de capas gratuitas citan la URL oficial y la fecha de consulta. Si al ejecutar un paso la doc dice otra cosa, prevalece la doc y se corrige aquí.

## Stack propuesto (2026-10-08): por descarte

Cloud Run quedó **descartado por el arquitecto** (D-10). Con eso, cada pieza se resuelve por descarte contra filtros duros: costo cero **sin tarjeta ni exposición a cobros**, los requisitos exigibles y RNF-18. El lab ya no compara runtimes: **verifica** que el stack cumple y mide las condiciones que lo reabrirían.

| Pieza | Elegido | Descartados y por qué | Lo reabre (lo mide el lab) |
|---|---|---|---|
| Runtime de la API | **Render Free**, Virginia, 1 servicio (D-10) | Cloud Run: exige facturación con tarjeta y deja expuesto a cobros (D-10). Fly.io: *"New organizations don't have a free tier"* (<https://docs.fly.io/about/pricing>). Railway Free: US$ 1/mes de crédito, y 512 MB 24/7 cuestan ≈ US$ 5 solo de RAM (<https://railway.com/pricing>). Koyeb: sin instancia de cómputo gratuita en su tabla (<https://www.koyeb.com/pricing>). Cloudflare Workers: 10 ms de CPU por request en Free (<https://developers.cloudflare.com/workers/platform/limits/>), y el scrypt del login y el parseo del Excel no caben. Todo consultado el 2026-10-08 | E1: p95 de `by-code` > umbral (D-08) en caliente o durante una importación con `worker_thread` |
| PostgreSQL | **Neon Free**, `aws-us-east-1` (D-03) | Supabase Free: se pausa tras 1 semana sin actividad y se reactiva a mano, 500 MB, sin respaldos, pooler sin prepared statements. Aiven Free: puede cambiar de nube o región cuando quiera. Render Postgres Free: expira a los 30 días. Fuentes en D-03 | E2: si el frío de Neon, sumado al resto, pasa el umbral. Solo entonces se corre E2b con Supabase |
| Búsqueda vectorial | **pgvector en Neon** (D-04) | Un servicio aparte suma una cuenta, una sincronización y un segundo filtro de permisos (RNF-08/RF-57), y cada candidato tiene su propio límite (D-04). Con 20 000 vectores, pgvector sobra | E7: si la BD con vectores no cabe en 1 GB. Mitigación previa: `halfvec` (la mitad del espacio) |
| Embeddings | **Cloudflare Workers AI**, `@cf/baai/bge-m3` (D-02) | Gemini Free: *"Used to improve our products: Yes"*, choca con RNF-18. Jina: cuota gratuita de una sola vez, no mensual. Fuentes en D-02 | E3: si la latencia del embedding de la consulta hace pasar el umbral |
| Objetos | **R2** (cerrada) | — | **P-02**: si activar R2 exige tarjeta |
| Medios (D2) | Worker de Cloudflare con JWT (cerrada) | — | E4: los 7 casos negativos y la CPU por invocación (10 ms) |
| Segundo plano | **`worker_thread` dentro del proceso de Render**: parseo fuera del event loop, bloques con *lease* y reanudación al arrancar (D-05) | Render Free no tiene background workers ni cron jobs (*"Other service types don't support Free instances"*, <https://render.com/docs/free>, 2026-10-08). Los patrones de Cloud Run desaparecen con D-10 | E1: RNF-05 durante la importación y RNF-19 al matar la instancia |
| Mantener viva la API | **Cron Trigger del mismo Worker de medios** → `GET /health` de Render cada 10 min, de lunes a sábado de 07:00 a 19:00 en Lima | Cron de GitHub Actions: en un repo privado, ~3 900 corridas al mes gastan buena parte de los 2 000 min gratis (<https://docs.github.com/en/billing/concepts/product-billing/github-actions>, 2026-10-08), y su hora de ejecución no es puntual | E1: con el cron activo, `cold.ts` no debe ver instancias nuevas dentro de la ventana |
| Neon despierto | **Sin keep-alive**: escala a cero a los 5 min y eso no se puede desactivar | Tenerlo despierto 24/7 con 0,25 CU consume ≈ 186 CU-h/mes, y el plan da **100 CU-h** (<https://neon.com/pricing>, 2026-10-08). Por eso el keep-alive de Render **no toca la BD** | E2: el frío de Neon (`dbconn`) se suma al primer request de cada sesión |
| Respaldo (RNF-14) | **GitHub Actions** diario: `pg_dump` → R2 (bucket privado aparte) | Render no tiene cron gratis y un Worker no puede correr `pg_dump` | E6: restauración completa medida desde el dump de la nube |
| LLM y frontend | Groq; estático en Cloudflare (fuera del lab) | — | — |

### Estrategias operativas y su riesgo (son riesgos, nunca garantías)

| Estrategia | Cuota que consume | Riesgo |
|---|---|---|
| Keep-alive de Render en el horario del museo | ≈ 312 h/mes de las **750 h gratis por workspace** (*"Render grants 750 Free instance hours to each workspace per calendar month"*, <https://render.com/docs/free>, 2026-10-08), más 15 min de cola por día. Usa 1 de los 5 Cron Triggers de la cuenta | Render no prohíbe ni avala los pings. *"Render might restart a Free web service at any time"*. Fuera de la ventana, el primer acceso tarda *"about one minute"*. Un segundo servicio Free en el mismo workspace comparte las 750 h |
| Neon escala a cero | 100 CU-h/mes por proyecto. Con uso en horario, el peor caso es ~12 h × 26 días × 0,25 CU ≈ 78 CU-h | Si se agota, la BD queda suspendida hasta el mes siguiente. Se verifica con `bench/neon-usage.ts` después de E1 |
| Ancho de banda de Render | 5 GB/mes en Hobby | **Sin medio de pago, Render suspende los servicios hasta el mes siguiente** en vez de cobrar. Para RNF-13 es mejor que un cobro, pero es una caída. E7 lo proyecta |
| Respaldo por GitHub Actions | ~2 min/día ≈ 60 de los 2 000 min/mes de un repo privado | El cron de GitHub puede retrasarse. El respaldo depende de la cuenta dueña del repo (P-01) |
| Embeddings en Workers AI | Reindexar 20 000 piezas ≈ 0,92 M tokens ≈ 990 de las **10 000 neuronas/día** (bge-m3: 1 075 neuronas por M de tokens) | Al pasarse, *"further operations will fail with an error"*: falla, no cobra (<https://developers.cloudflare.com/workers-ai/platform/pricing/>, 2026-10-08) |
| Fotos en R2 | 10 GB-mes gratis. Fotos < 10 GB (P-07) más dumps de ~20 MB | Por encima de 10 GB **se cobra** (<https://developers.cloudflare.com/r2/pricing/>, 2026-10-08). Ver P-02 |

## Preguntas que no puedo cerrar yo (personas o institución)

| ID | Pregunta | Por qué importa | Mi propuesta por defecto |
|---|---|---|---|
| P-01 | ¿**A nombre de quién** quedan las cuentas de producción (Render, Neon, Cloudflare, GitHub) y quién recibe los correos de aviso? | Sin personal de TI, los avisos de suspensión (cuota de Neon, ancho de banda de Render) y el respaldo dependen de que alguien los lea. Al terminar el curso, alguien tiene que heredar las cuentas | Un correo institucional del museo como dueño y el grupo como colaborador. **No afecta al lab**, que usa tus cuentas |
| P-02 | Si Cloudflare **pide tarjeta para activar R2**, ¿quién la pone? | Es la misma objeción que descartó Cloud Run, aunque aquí el riesgo es acotado: el egress es gratis y el almacenamiento solo crece con las fotos (< 10 GB). La doc oficial no lo aclara y varias guías de terceros dicen que sí la pide | Si la pide y nadie del museo puede ponerla, se reabre "objetos en R2", que es una decisión cerrada y te toca a ti. Candidato a verificar: Backblaze B2 |
| P-03 | ¿En qué **horario** usa el personal el sistema? | Define la ventana del keep-alive. Fuera de ella, el primer acceso tarda ~1 min | Lunes a sábado de 07:00 a 19:00 (Lima). Se cambia en una línea de `worker/wrangler.jsonc` |
| P-04 | D-08: ¿vale **3 s (ERS v2) o 5 s (catálogo)**? | Es un acuerdo del grupo sobre qué documento manda | Solo hay que cerrarla si el p95 medido cae **entre 3 y 5 s**. Por debajo de 3 s, la pregunta desaparece |

## Decisiones del arquitecto

| ID | Decisión | Estado |
|---|---|---|
| D-10 | Cloud Run fuera del lab y del stack | **Cerrada por el arquitecto** (2026-10-08) |
| D-02 | Embeddings | **Cerrada por descarte**: Workers AI. Falta tu visto bueno |
| D-03 | BD | **Cerrada por descarte**: Neon; E2b solo si E2 la reabre. Falta tu visto bueno |
| D-04 | Vectorial | **Cerrada por descarte**: pgvector; E3-B no se corre. Falta tu visto bueno |
| D-05 | Segundo plano | **Cerrada por descarte**: `worker_thread` + `PARSE_IN_WORKER=1` en Render. Falta tu visto bueno |
| D-08 | Umbral de RNF-04 | Abierta, pero solo importa si el p95 cae entre 3 y 5 s (P-04) |

### D-10: Cloud Run descartado (2026-10-08)

Lo decidió el arquitecto. La capa gratuita de Cloud Run exige una cuenta de facturación *"Paid or Free Trial [...] active and in good standing"* (<https://docs.cloud.google.com/free/docs/free-cloud-features>, consultada el 2026-10-08) y deja expuesto a cobros por exceso. Gestionar esa cuenta con un museo sin personal de TI no es viable y choca con RNF-13. Consecuencias: D-07 (cuenta de GCP) y E5 (presupuesto y corte automático) dejan de aplicar, y H3 sale de los pasos humanos. El código de GCP (`infra/gcp/`, `infra/billing-killswitch/`, `bench/cloudrun-usage.ts` y los modos `cloud_tasks`, `cloud_run_job` y `after_response`) se queda en el repo sin usar, como evidencia de la alternativa evaluada.

### D-08: Umbral de RNF-04

La ERS v2 (`internals/04.[Proyecto].ERS_MATP_Final.v2.docx`, §3.2.1) dice **"en menos de 3 segundos"**. El catálogo consolidado (`internals/Museo.CatalogoRequisitosConsolidado.vFinal.xlsx`, hoja "Requisitos no funcionales") y `AGENTS.md` dicen **5 s**. Cada tabla de E1 muestra el p95 con un ✓/✗ para los dos umbrales (`bench/lib/scenarios.ts`, `THRESHOLDS_MS`). Al cerrarlo hay que corregir el documento que quede mal.

### D-02: Proveedor de embeddings (evidencia del descarte, consultado el 2026-10-08)

Datos que pesan: el texto a embeber de las 20 000 piezas suma ≈ **0,92 M tokens** (medido con `embed-build`: ~46 tokens por pieza). Groq **no ofrece embeddings** (lista de modelos en <https://console.groq.com/docs/models>, consultada el 2026-10-08), así que hace falta otro proveedor sí o sí.

| Opción | Capa gratuita | Tradeoff |
|---|---|---|
| **A. Cloudflare Workers AI**, `@cf/baai/bge-m3` (multilingüe, 1 024 dims) | 10 000 neuronas/día; bge-m3 cuesta 1 075 neuronas por M de tokens, o sea ≈ 9 M tokens/día. Al pasarse **falla, no cobra** (<https://developers.cloudflare.com/workers-ai/platform/pricing/>, consultada el 2026-10-08) | Misma cuenta que R2 y el Worker: un proveedor menos. Cloudflare **no entrena** con el contenido (<https://developers.cloudflare.com/workers-ai/platform/privacy/>). Una reindexación completa usa ~10 % de la cuota diaria. Contras: 1 024 dims fijas; medido en local, 256 dims ocupan 49 MB con HNSW, y 1 024 dims ≈ 4× (ver E7) |
| B. **Google Gemini API**, `gemini-embedding-2` (128–3 072 dims, Matryoshka) | Gratis en la capa gratuita (<https://ai.google.dev/gemini-api/docs/pricing>) | Dimensiones ajustables. **En la capa gratuita, Google declara "Used to improve our products: Yes"**, lo que choca con RNF-18 en cuanto haya datos reales. La capa de pago exige facturación |
| C. **Jina AI** (`jina-embeddings-v3` o `v5-text-small`, Matryoshka hasta 32 dims) | Tokens gratis al crear la clave, pero **la página no dice cuántos**. 100 RPM / 100K TPM (<https://jina.ai/embeddings/>) | No entrena con lo que recibe. Pero la cuota gratuita parece una asignación única, no mensual: no sirve como costo cero sostenido |

**Descarte:** A es la única con cuota renovable, sin cobro por exceso y sin entrenamiento. Sus 1 024 dims ya no pesan, porque con pgvector (D-04) no hace falta Vectorize, y el espacio se ve en E7 (≈ 4 × 49 MB). Workers AI también ofrece `@cf/qwen/qwen3-embedding-0.6b` al mismo costo (1 075 neuronas por M de tokens): elegir entre modelos del mismo proveedor no cambia la arquitectura, y con datos sintéticos la calidad no se puede juzgar, así que queda para el producto. El código tiene los tres adaptadores más uno `fake` (`api/src/embeddings/index.ts`).

### D-03: BD (evidencia del descarte, consultado el 2026-10-08)

Neon Free: 1 GB por proyecto, 100 CU-horas/mes por proyecto, 5 GB/mes de transferencia, **escala a cero a los 5 min (no se puede desactivar)**, historial de restauración de 6 h y *"no credit card required"*. Si se agota el cómputo o la transferencia, la BD queda suspendida hasta el mes siguiente (<https://neon.com/pricing>, <https://neon.com/docs/introduction/plans>).

| Opción | Lo opuesto a Neon | Tradeoff |
|---|---|---|
| **A. Supabase Free** (región us-east-1) | Cómputo **siempre encendido**: sin arranque en frío por consulta. Pero **el proyecto se pausa tras 1 semana sin actividad** y hay que reactivarlo a mano (<https://supabase.com/pricing>) | 500 MB de BD (la mitad que Neon), 5 GB de egress, 2 proyectos, **sin respaldos**. La conexión directa es **solo IPv6** en Free y Render no tiene salida IPv6 por defecto: hay que ir por el pooler Supavisor, que **en modo transacción no admite prepared statements** (<https://supabase.com/docs/guides/database/connecting-to-postgres>) |
| B. **Aiven Free PostgreSQL** | Siempre encendido, sin tarjeta, sin límite de tiempo | 1 CPU, 1 GB de RAM, 1 GB de disco, `max_connections=20`. Se puede apagar por inactividad (con aviso), y **Aiven puede cambiar la nube o la región cuando quiera**: no hay co-ubicación garantizada (<https://aiven.io/docs/products/postgresql/concepts/pg-free-tier>) |
| ~~Render Postgres Free~~ | — | **Descartada**: expira a los 30 días (<https://render.com/docs/free>) |

**Descarte:** Neon no pide tarjeta, tiene el doble de espacio que Supabase y despierta solo. Supabase solo gana en el arranque en frío, y a cambio se pausa a la semana sin uso y hay que reactivarlo a mano, algo inviable sin personal de TI salvo con otro keep-alive. Por eso Supabase queda como **plan B medible**: E2b (`--db alt`, `ALT_DATABASE_URL*`) se corre solo si el frío de Neon tumba el umbral en E2.

### D-04: Servicio vectorial aparte (evidencia del descarte, consultado el 2026-10-08)

| Opción | Capa gratuita | Tradeoff |
|---|---|---|
| A. **Upstash Vector** | 10 000 consultas + actualizaciones por día, hasta 1 536 dims, N. Virginia (AWS) (<https://upstash.com/pricing/vector>) | Co-ubicado y REST simple. La cuota diaria incluye las inserciones: reindexar 20 000 piezas puede pasarse del día |
| B. **Pinecone Starter** | 2 GB, 1 M de lecturas y 2 M de escrituras/mes, 5 índices, **solo AWS us-east-1** (<https://www.pinecone.io/pricing/>) | Co-ubicado por diseño. Pinecone eliminó el archivado por inactividad en 2023 (<https://www.pinecone.io/blog/gcp-starter/>), pero **no lo pude confirmar para 2026** |
| C. **Qdrant Cloud Free** | 0,5 vCPU, 1 GB de RAM, 4 GB de disco | **Se suspende tras 1 semana sin uso y se borra a las 4 semanas** (<https://qdrant.tech/documentation/cloud/create-cluster/>). Elección de región limitada |
| D. **Cloudflare Vectorize** | 5 M de dimensiones almacenadas, 30 M consultadas/mes (<https://developers.cloudflare.com/vectorize/platform/pricing/>) | Con 20 000 piezas exige **≤ 250 dims**: no sirve con bge-m3 |

**Descarte:** todos suman una cuenta, una sincronización y un segundo filtro de permisos (el servicio devuelve ids y la API tiene que reaplicar permisos y bajas en Postgres, `api/src/routes/semantic.ts`), y cada uno trae su propio riesgo (ver la tabla). pgvector filtra permisos en el mismo SQL y no agrega cuenta. Los adaptadores quedan en `api/src/vector/` por si E7 reabre la decisión.

### D-05: Patrón de segundo plano (evidencia del descarte)

Contenedor local con los límites de Render Free (`--cpus 0.1 --memory 512m`), 10 clientes buscando mientras se importan 4 380 filas (2026-10-08, `bench/load.ts`, datos en `results/raw/local/e1_load.csv`):

| Configuración | p95 antes | p95 durante el parseo | Errores |
|---|---|---|---|
| Todo en el hilo principal (`IMPORT_MODE=inline`) | 331 ms | **13 729 ms** | 2 timeouts |
| `PARSE_IN_WORKER=1` + `IMPORT_MODE=worker_thread` | 332 ms | **1 474 ms** | 0 |

El parseo con SheetJS bloquea el event loop: con 0,1 CPU, sacarlo del hilo principal decide si RNF-04 se cumple durante una importación. Sin Cloud Run (D-10), y sin background workers ni cron en Render Free, la única opción es `worker_thread` en el mismo proceso. `infra/runtime-env.mjs` la deja por defecto en Render, y E1 la verifica en la nube (RNF-05 y RNF-19). Si aun así RNF-05 falla, la mitigación es operativa: importar fuera del horario de consulta.

## Decisiones cerradas por el arquitecto (anteriores)

| ID | Decisión | Fecha | Elegido |
|---|---|---|---|
| D-06 | Región | 2026-10-01 | **A. N. Virginia**: Neon `aws-us-east-1`, Render Virginia, R2 `enam` |
| D-07 | Cuenta de Google para GCP | 2026-10-08 | ~~B. Gmail personal~~ **Ya no aplica** (D-10) |
| D-01 | Columnas del Excel a excluir o anonimizar | 2026-10-08 | **Replanteada: no aplica.** Ningún dato real sale de la máquina (ver abajo) |
| D-09 | Alcance del lab | 2026-10-08 | E3 completo, **sin medir Groq**. Se agregan E6 (obligatorio), E7, E8 y E9. Las fotos reales suman **menos de 10 GB** (P-07). Ajustado por D-10 y D-04: E3 solo con pgvector |

### D-01 replanteada (2026-10-08)

Para decidir arquitectura no hacen falta los valores reales, sino la **forma** de los datos: 46 columnas, tipos mezclados, tasas de llenado, longitudes de texto, celdas multilínea y formatos de código. Por eso:

- El Excel real solo lo leen en local `tools/profile-excel`, que extrae estadísticas, y `tools/compare-profile`, que mide la fidelidad.
- Todo lo que va a la nube (Neon, los runtimes, los embeddings) sale de `tools/synth`: datos **100 % sintéticos** generados a partir de esas estadísticas, con un vocabulario genérico y una semilla fija.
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

### D-07: Cuenta de GCP (ya no aplica por D-10; se conserva la evidencia)

La capa gratuita de GCP exige una cuenta de facturación *"Paid or Free Trial [...] active and in good standing"* (<https://docs.cloud.google.com/free/docs/free-cloud-features>, consultada el 2026-10-08). Cloud Run "gratis" **exige tarjeta y deja expuesto a cobros por exceso**. Ese hecho es el que sostiene D-10.

## Hallazgos para el producto (salen del lab; no son decisiones del lab)

- **El parseo de Excel debe salir del event loop** (ver D-05).
- **Arranque con 0,1 CPU** (contenedor local con los límites de Render Free, 2026-10-08): la app arranca en 7,3 s. Solo importar `better-auth` toma 4,8 s y `pdfkit` 2,1 s (este último ya se carga de forma diferida). Ese tiempo se suma al spin-up de Render, que su doc estima en "about one minute" (<https://render.com/docs/free>). Por eso existe el keep-alive.
- **El hash por defecto de BetterAuth 1.7.7 es `scrypt` de `node:crypto`** (N=16384, r=16): ≈ 32 MiB de RAM por login, en el threadpool de libuv. Con 512 MB, 4 logins simultáneos ocupan ~128 MiB.
- **BetterAuth limita `/sign-in` a 3 intentos cada 10 s por IP** (regla por defecto, en memoria y por instancia). Los usuarios del museo comparten la IP pública del NAT. Además, detrás del proxy de Render hay que configurar `advanced.ipAddress.ipAddressHeaders`, o BetterAuth usa un solo cubo compartido por ruta (lo avisa en el log).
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
- 2026-10-08: p95 con IC95 por bootstrap; nunca se descartan atípicos. Error = red caída o 5xx; un 404 por permisos es una respuesta válida.
- 2026-10-08: la API declara `Server-Timing` (app, db, dbconn, auth, emb, vec, cpu, bytes de BD) y `X-Instance-Id/Seq/Uptime`: el frío se clasifica con evidencia del servidor, no por la latencia.
- 2026-10-08: bytes BD→API medidos en el socket de `pg` (aproximación con TLS); la cifra oficial de egress sale de la API de Neon (`bench/neon-usage.ts`).
- 2026-10-08: importación con **lease** de 60 s y bloques de 500 filas, cada uno en una transacción. El corte se simula con `SIGKILL` dentro de la transacción del bloque N+1 (`LAB_ALLOW_CRASH=1`). El endpoint de lab `rollback` permite repetir mediciones sobre la misma base.
- 2026-10-08: el archivo de importación se guarda en Postgres (`import_file`, bytea) para que cualquier runner lo lea sin depender de R2. Su peso se mide en E7 (purga de staging).
- 2026-10-08: `ANALYZE` explícito tras el `COPY` y al terminar el lote.
- 2026-10-08: perfil estadístico **público** commiteado en `tools/fixtures/` (sin máscaras de columnas sensibles ni conteos de señales), para que el sintético sea reproducible sin el Excel.
- 2026-10-08: tolerancias de fidelidad del sintético: |Δ llenado| ≤ 3 pp y |Δ texto| ≤ 5 pp por columna; volumen de texto por fila ±15 %.
- 2026-10-08: Render **construye desde el Dockerfile del repo y el commit exacto** (autoDeploy apagado). `/health` reporta `GIT_SHA`.
- 2026-10-08: variables de entorno en texto plano en el runtime. Es un **riesgo del lab**, no del producto.
- 2026-10-08: `pdfkit` se carga de forma diferida (ahorra ~2 s de arranque con 0,1 CPU).
- 2026-10-08: rate limit de BetterAuth con su configuración por defecto (realista); el bench respeta `X-Retry-After` y cuenta los 429.
- 2026-10-08: buckets R2 con pista de ubicación `enam` (este de Norteamérica), `r2.dev` desactivado y sin dominio propio.
- 2026-10-08: respaldo con `pg_dump -Fc --no-owner --no-privileges` desde un contenedor `postgres:<versión del servidor>`, porque los roles de Neon no existen en la BD de restauración.
- 2026-10-08: adaptadores de embeddings (`cloudflare`, `gemini`, `jina`, `fake`) y de servicios vectoriales (`upstash`, `pinecone`, `qdrant`, `vectorize`) en el código; tras D-02 y D-04 solo se usan `cloudflare` y `pgvector`.
- 2026-10-08: tras D-10, el keep-alive de Render es un **Cron Trigger del mismo Worker de medios** (`scheduled` en `worker/src/index.ts`; `KEEPALIVE_URL` la fija `infra/cloudflare/setup.sh`): un despliegue y una cuenta menos.
- 2026-10-08: Render despliega por defecto `IMPORT_MODE=worker_thread` y `PARSE_IN_WORKER=1` (D-05). Para medir la línea base con todo en el hilo principal hay que poner `PARSE_IN_WORKER=0` en `.env` y redesplegar.
- 2026-10-08: `cold.ts` baja a n=12 en **una sola tarde** que cruza el fin de la ventana del keep-alive. La diferencia esperada (~1 min contra 3 s) es de un orden de magnitud: no hace falta un IC para verla.
- 2026-10-08: los secretos de GitHub Actions para E6 los carga `infra/backup/github-setup.sh` con `gh secret set` por stdin, sin mostrarlos. Sale un paso de consola humano.
- 2026-10-08: fotos de E4/E9 **sintéticas por defecto** (`--synthetic`): la forma de la prueba (tokens, denegaciones, CPU, miniaturas) no depende del contenido y así no sale ninguna foto real.
