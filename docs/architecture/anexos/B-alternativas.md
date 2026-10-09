# Anexo B: alternativas evaluadas y descartadas

Anexo de [`../informe-laboratorio.md`](../informe-laboratorio.md). Por cada bloque se lista qué se evaluó, por qué quedó fuera y la fuente oficial con su fecha de consulta.

**Cómo se descartó.** Primero se aplican los **filtros duros**:
- costo cero **sin tarjeta ni exposición a cobros** (RNF-13, interpretado como D-10);
- RNF-18 (Ley 29733);
- los requisitos exigibles;
- el conjunto de funciones de PostgreSQL.

Si queda una sola opción, se cierra con la condición medible que la reabriría. Cuando quedaron dos (el runtime), se midieron las dos.

> Las capas gratuitas cambian. Toda cifra de este anexo vale **a la fecha indicada** y debe revalidarse **en el alta real** de cada cuenta, no solo en la página de precios: R2 pidió tarjeta al activarse aunque su página anunciaba una capa gratuita.

Evidencia original: [`DECISIONS.md` en `lab@221cf39`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/221cf39/DECISIONS.md).

## B.1 Cómputo de la API (runtime)

| Opción | Veredicto | Motivo | Fuente (consulta) |
|---|---|---|---|
| **Vercel Hobby** (Functions con Fluid compute) | **Elegida** (D-11) | Pasa todos los filtros. 1 vCPU y 2 GB por invocación, sin spin-up y sin keep-alive. Al agotar la cuota se pausa, no cobra | <https://vercel.com/docs/plans/hobby>, <https://vercel.com/docs/functions/limitations> (2026-10-08) |
| **Render Free** (web service con Docker) | **Plan B medido** | Cumple con 5 s, pero solo con keep-alive (spin-up de *"about one minute"* tras 15 min sin tráfico). Con 0,1 CPU importa y exporta de 3 a 7 veces más lento | <https://render.com/docs/free> (2026-10-08) |
| Google Cloud Run | Descartada (D-10) | Su capa gratuita exige una cuenta de facturación *"Paid or Free Trial [...] active and in good standing"*: pide tarjeta y deja expuesto a cobros por exceso | <https://docs.cloud.google.com/free/docs/free-cloud-features> (2026-10-08) |
| Fly.io | Descartada | *"New organizations don't have a free tier"* | <https://docs.fly.io/about/pricing> (2026-10-08) |
| Railway | Descartada | US$ 1/mes de crédito; 512 MB las 24 h cuestan ≈ US$ 5 solo de RAM | <https://railway.com/pricing> (2026-10-08) |
| Koyeb | Descartada | Su tabla no tiene una instancia de cómputo gratuita | <https://www.koyeb.com/pricing> (2026-10-08) |
| Cloudflare Workers como API | Descartada | 10 ms de CPU por request en Free. El scrypt del login (124 ms de CPU medidos) y el parseo de Excel no caben | <https://developers.cloudflare.com/workers/platform/limits/> (2026-10-08) |

**Vercel contra Render en una tabla** (detalle en el Anexo A):

| | Render Free | Vercel Hobby |
|---|---|---|
| CPU y RAM | 0,1 CPU, 512 MB | 1 vCPU, 2 GB por invocación |
| Inactividad | Se duerme a los 15 min; despierta en ~1 min | Arranque en frío de función (medido: ≤ 2,7 s con Neon dormido) |
| Cuota mensual | 750 h de instancia por workspace; 5 GB de ancho de banda saliente | 4 h de CPU activa; 360 GB-h de memoria; 1 M de invocaciones; 100 GB de transferencia |
| Al pasarse | Suspende los servicios hasta el mes siguiente | Pausa la función hasta que pasen 30 días |
| Límites por request | Sin límite práctico | 300 s; 4,5 MB de cuerpo de request o de respuesta (salvo streaming) |
| Segundo plano | Proceso de larga vida: `worker_thread` y reanudación al arrancar | Sin proceso de larga vida: todo dentro del request |
| Términos | Sin restricción de uso | *"Hobby teams are restricted to non-commercial personal use only"*, y no tiene colaboración en equipo (<https://vercel.com/docs/limits/fair-use-guidelines>) |

## B.2 Base de datos (PostgreSQL)

Filtro excluyente: transacciones, JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish` y CTE recursivas. pgvector solo desempata.

| Opción | Veredicto | Motivo | Fuente (consulta) |
|---|---|---|---|
| **Neon Free** (`aws-us-east-1`) | **Elegida** (D-03) | 1 GB por proyecto, 100 CU-h/mes y sin tarjeta. Escala a cero a los 5 min y despierta sola (+0,8 a 1,5 s medidos) | <https://neon.com/pricing>, <https://neon.com/docs/introduction/plans> (2026-10-08) |
| Supabase Free | Plan B no ejecutado (E2b) | Se pausa tras 1 semana sin actividad y **se reactiva a mano** (inviable sin TI). 500 MB, sin respaldos. Conexión directa solo por IPv6; el pooler en modo transacción no admite prepared statements | <https://supabase.com/pricing>, <https://supabase.com/docs/guides/database/connecting-to-postgres> (2026-10-08) |
| Aiven Free | Descartada | 1 GB y `max_connections=20`. Puede apagarse por inactividad y **cambiar de nube o región cuando quiera**: no hay co-ubicación garantizada | <https://aiven.io/docs/products/postgresql/concepts/pg-free-tier> (2026-10-08) |
| Render Postgres Free | Descartada | Expira a los 30 días | <https://render.com/docs/free> (2026-10-08) |

## B.3 Búsqueda vectorial

| Opción | Veredicto | Motivo | Fuente (consulta) |
|---|---|---|---|
| **pgvector en Neon** | **Elegida** (D-04) | Ya viene en Neon (0.8.6 con HNSW). Filtra permisos y bajas en el mismo SQL. No agrega cuenta ni sincronización | E2 |
| Upstash Vector | Descartada | 10 000 consultas + actualizaciones por día: reindexar 20 000 piezas puede pasarse del día | <https://upstash.com/pricing/vector> (2026-10-08) |
| Pinecone Starter | Descartada | Co-ubicado en us-east-1, pero suma una cuenta, una sincronización y un segundo filtro de permisos. No se pudo confirmar para 2026 la política de archivado por inactividad | <https://www.pinecone.io/pricing/> (2026-10-08) |
| Qdrant Cloud Free | Descartada | Se suspende tras 1 semana sin uso y **se borra a las 4 semanas** | <https://qdrant.tech/documentation/cloud/create-cluster/> (2026-10-08) |
| Cloudflare Vectorize | Descartada | 5 M de dimensiones almacenadas: con 20 000 piezas obliga a ≤ 250 dims, y no sirve con bge-m3 (1 024) | <https://developers.cloudflare.com/vectorize/platform/pricing/> (2026-10-08) |

**Motivo común:** un servicio aparte devuelve ids, y la API tiene que volver a aplicar en Postgres los permisos por colección, la visibilidad de campos y las bajas (RNF-08, RF-57). Son dos fuentes de verdad para la autorización.

## B.4 Embeddings (proveedor externo, decisión cerrada del grupo)

| Opción | Veredicto | Motivo | Fuente (consulta) |
|---|---|---|---|
| **Cloudflare Workers AI**, `@cf/baai/bge-m3` (1 024 dims, multilingüe) | **Elegida** (D-02) | 10 000 neuronas/día (≈ 9 M de tokens con bge-m3). Al pasarse **falla, no cobra**. No entrena con el contenido | <https://developers.cloudflare.com/workers-ai/platform/pricing/>, <https://developers.cloudflare.com/workers-ai/platform/privacy/> (2026-10-08) |
| Google Gemini API (capa gratuita) | Descartada | *"Used to improve our products: Yes"* en la capa gratuita: choca con RNF-18 | <https://ai.google.dev/gemini-api/docs/pricing> (2026-10-08) |
| Jina AI | Descartada | La cuota gratuita parece una asignación única, no mensual | <https://jina.ai/embeddings/> (2026-10-08) |
| Groq | No aplica | No ofrece embeddings | <https://console.groq.com/docs/models> (2026-10-08) |

Queda abierto, sin cambiar la arquitectura: `@cf/qwen/qwen3-embedding-0.6b` tiene el mismo proveedor y el mismo costo. Su calidad solo se puede juzgar con datos reales.

## B.5 Almacenamiento de objetos (fotos, miniaturas, respaldos)

Filtros: sin tarjeta, ≥ 10 GB (P-07), buckets privados y API S3.

| Opción | Veredicto | Motivo | Fuente (consulta) |
|---|---|---|---|
| **Backblaze B2** (US East, `us-east-005`) | **Elegida** (D-12) | 10 GB gratis; buckets privados sin requisitos; egress gratis hacia Cloudflare; clases A, B y C gratis. El alta no pidió tarjeta | <https://www.backblaze.com/cloud-storage/pricing>, <https://www.backblaze.com/docs/cloud-storage-data-regions> (2026-10-08) |
| Cloudflare R2 | Descartada | **Pidió tarjeta al activarlo** (observado el 2026-10-08) | Alta real |
| Vercel Blob (Hobby) | Descartada | 1 GB: no caben las fotos | <https://vercel.com/docs/vercel-blob/usage-and-pricing> (2026-10-08) |
| Supabase Storage (Free) | Descartada | 1 GB y pausa semanal | <https://supabase.com/pricing> (2026-10-08) |
| AWS S3, GCS, Azure Blob | Descartadas | Exigen tarjeta | — |

## B.6 Miniaturas y procesamiento de imágenes

| Opción | Veredicto | Motivo |
|---|---|---|
| **Generar la miniatura en el navegador** al subir y subirla como otro objeto | **Elegida** | No necesita servicio ni CPU del servidor |
| Cloudflare Images (binding) | Descartada | *"A subscription is required to add storage and unlock additional features"*, incluso en la capa gratuita (observado el 2026-10-08) |
| Generarla en la API | No evaluada a fondo | Gastaría CPU activa de Vercel, y cada foto (hasta 15 MB) tendría que pasar por la función, que acepta 4,5 MB |

## B.7 Segundo plano (importación y reanudación)

| Opción | Veredicto | Motivo |
|---|---|---|
| **Vercel:** dentro del request (hasta 300 s), con el parseo en `worker_thread`, bloques con *lease* y **retoma al consultar el lote** | **Elegida** (D-05) | Medida: 4 380 filas en 3,6 s y 20 000 filas en 11,4 s, sin mover la búsqueda (p95 ≤ 331 ms) |
| **Render:** `worker_thread` en el proceso, con reanudación al arrancar | Plan B (D-05) | Medida. Render Free no tiene background workers ni cron (*"Other service types don't support Free instances"*, <https://render.com/docs/free>, 2026-10-08) |
| Todo en el hilo principal | Descartada | Con 0,1 CPU, el p95 de la búsqueda subió a 13,7 s durante el parseo, con timeouts (local) |
| Cloud Tasks o Cloud Run Jobs | Descartadas con D-10 | El código queda en el repo como evidencia (`IMPORT_MODE=cloud_tasks` y `cloud_run_job`) |
| `waitUntil` o Vercel Workflows | No evaluadas | Dentro del request alcanzó (11,4 s de 300 s). Quedan como salida si la importación crece |

## B.8 Respaldo programado (RNF-14)

| Opción | Veredicto | Motivo |
|---|---|---|
| **GitHub Actions** (cron diario, `pg_dump` → B2) | **Elegida** | ~60 de los 2 000 min/mes de un repo privado (<https://docs.github.com/en/billing/concepts/product-billing/github-actions>, 2026-10-08) |
| Cron de Render | Descartada | Render Free no tiene cron jobs |
| Cron de Vercel Hobby | Descartada | Una función no tiene el binario `pg_dump` |
| Cron Trigger de Cloudflare | Descartada | Un Worker no puede correr `pg_dump` |

Según el arquitecto, el destino del respaldo **no condiciona el stack**: `pg_dump` funciona con cualquier destino gratuito.

## B.9 Mantener viva la instancia (solo si se activa Render)

| Opción | Veredicto | Motivo |
|---|---|---|
| **Cron Trigger del mismo Worker de medios** → `GET /health` cada 10 min, de lunes a sábado de 07:00 a 19:00 en Lima | **Lista, sin uso** (solo plan B) | Ya está en `worker/src/index.ts`. Gasta ≈ 312 de las 750 h/mes de Render. Es una práctica tolerada, no una garantía |
| Cron de GitHub Actions | Descartada | ~3 900 corridas al mes gastan buena parte de los 2 000 min, y su horario no es puntual |
| Mantener Neon despierto | Descartada | 24/7 con 0,25 CU ≈ 186 CU-h/mes contra 100 de cuota. Por eso `/health` **no toca la BD** |

## B.10 Región

| Opción | Veredicto | Motivo |
|---|---|---|
| **N. Virginia**: Neon `aws-us-east-1`, Vercel `iad1`, B2 US East y Render Virginia | **Elegida** (D-06) | Es la única región donde coinciden todos los proveedores elegidos. RTT desde Lima: ~124 ms |
| São Paulo (`sa-east-1`) | Descartada | 14 ms menos de RTT, pero Render solo ofrece Oregon, Ohio, Virginia, Frankfurt y Singapur (<https://render.com/docs/regions>, 2026-10-08), y separar el runtime de la BD cuesta más que esos 14 ms |
