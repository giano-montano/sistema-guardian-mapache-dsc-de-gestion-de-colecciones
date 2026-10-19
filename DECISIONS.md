# Decisiones

Las cifras de capas gratuitas citan la URL oficial y la fecha de consulta. Si al ejecutar un paso la doc dice otra cosa, prevalece la doc y se corrige aquí.

## Stack propuesto (2026-10-08): por descarte

Cloud Run quedó **descartado por el arquitecto** (D-10). Con eso, cada pieza se resuelve por descarte contra filtros duros: costo cero **sin tarjeta ni exposición a cobros**, los requisitos exigibles y RNF-18. El lab **verifica** que el stack cumple y mide las condiciones que lo reabrirían.

**Cambios del 2026-10-08 (tarde):** R2 pidió tarjeta y se **reabrió el almacenamiento de objetos** (D-12: Backblaze B2). Vercel no estaba en el primer descarte y sí pasa los filtros técnicos, así que el **runtime vuelve a estar abierto** (D-11: Render vs Vercel) hasta que el arquitecto resuelva P-05. D-08 quedó cerrada en **5 s**.

**Cambios del 2026-10-08 (noche):** P-05 = **A** (Vercel se mide). D-12 tiene el visto bueno, y D-02 a D-05 quedan cerradas por descarte. **D-11 va a Vercel** si E1 lo confirma (ver D-11), con Render como plan B con el mismo código. Cloudflare Images pide suscripción, así que **las miniaturas se generan en el navegador**. La tarde de `cold.ts` no se hace: el frío se **provoca** por API (`bench/cold-forced.ts`).

**Cierre del 2026-10-08:** E1 se midió en Vercel y en Render, y **D-11 queda cerrada en Vercel Hobby**, con Render como plan B medido (ver D-11). El stack queda completo y sin keep-alive.

| Pieza | Elegido | Descartados y por qué | Lo reabre (lo mide el lab) |
|---|---|---|---|
| Runtime de la API | **Vercel Hobby** (`iad1`, Fluid compute): D-11 cerrada el 2026-10-08 con E1 medido. **Render Free** queda como plan B con el mismo código (`api/Dockerfile`, `infra/render/`), también medido | Cloud Run: exige facturación con tarjeta y deja expuesto a cobros (D-10). Fly.io: *"New organizations don't have a free tier"* (<https://docs.fly.io/about/pricing>). Railway Free: US$ 1/mes de crédito, y 512 MB 24/7 cuestan ≈ US$ 5 solo de RAM (<https://railway.com/pricing>). Koyeb: sin instancia de cómputo gratuita en su tabla (<https://www.koyeb.com/pricing>). Cloudflare Workers: 10 ms de CPU por request en Free (<https://developers.cloudflare.com/workers/platform/limits/>), y el scrypt del login y el parseo del Excel no caben. Todo consultado el 2026-10-08 E1: p95 de `by-code` < 5 s en caliente, durante una importación y en frío provocado; CPU activa proyectada < 50 % de las 4 h/mes; o que alguien cobre por mantener el sistema (términos de Hobby) |
| PostgreSQL | **Neon Free**, `aws-us-east-1` (D-03) | Supabase Free: se pausa tras 1 semana sin actividad y se reactiva a mano, 500 MB, sin respaldos, pooler sin prepared statements. Aiven Free: puede cambiar de nube o región cuando quiera. Render Postgres Free: expira a los 30 días. Fuentes en D-03 | E2: si el frío de Neon, sumado al resto, pasa el umbral. Solo entonces se corre E2b con Supabase |
| Búsqueda vectorial | **pgvector en Neon** (D-04) | Un servicio aparte suma una cuenta, una sincronización y un segundo filtro de permisos (RNF-08/RF-57), y cada candidato tiene su propio límite (D-04). Con 20 000 vectores, pgvector sobra | E7: si la BD con vectores no cabe en 1 GB. Mitigación previa: `halfvec` (la mitad del espacio) |
| Embeddings | **Cloudflare Workers AI**, `@cf/baai/bge-m3` (D-02) | Gemini Free: *"Used to improve our products: Yes"*, choca con RNF-18. Jina: cuota gratuita de una sola vez, no mensual. Fuentes en D-02 | E3: si la latencia del embedding de la consulta hace pasar el umbral |
| Objetos | **Backblaze B2**, `us-east-005` (US East), buckets privados creados por `infra/b2/setup.ts` (D-12, cerrada; visto bueno del 2026-10-08) | R2: **pidió tarjeta al activarlo** (lo observó el arquitecto el 2026-10-08). Vercel Blob Hobby: 1 GB (<https://vercel.com/docs/vercel-blob/usage-and-pricing>). Supabase Storage Free: 1 GB y pausa semanal (<https://supabase.com/pricing>). S3, GCS y Azure: exigen tarjeta. Consultado el 2026-10-08 Que B2 pase de 8 GB de fotos y miniaturas (tope propio de la API, `MEDIA_QUOTA_BYTES`), o que B2 cambie su capa gratuita |
| Medios (D2) | Worker de Cloudflare con JWT (cerrada). **Cambia el origen**: el Worker firma con S3 (`aws4fetch`) contra B2 en vez de usar el binding de R2. **Miniaturas en el navegador**: se suben como un objeto más (`thumb_of`) | Images binding: pide suscripción incluso en la capa gratuita (*"A subscription is required to add storage and unlock additional features"*, observado por el arquitecto el 2026-10-08) | E4: los 7 casos negativos y la CPU por invocación (10 ms, ahora con la firma SigV4 incluida) |
| Segundo plano | **Render:** `worker_thread` dentro del proceso: parseo fuera del event loop, bloques con *lease* y reanudación al arrancar (D-05). **Vercel:** dentro del request (1 vCPU, hasta 300 s), con *lease* y reanudación en el siguiente request | Render Free no tiene background workers ni cron jobs (*"Other service types don't support Free instances"*, <https://render.com/docs/free>, 2026-10-08). Los patrones de Cloud Run desaparecen con D-10 | E1: RNF-05 durante la importación y RNF-19 al matar la instancia |
| Mantener viva la API | **No hace falta** (D-11 = Vercel): el peor frío medido fue de 2,7 s. **Solo si se activa el plan B (Render):** Cron Trigger del mismo Worker de medios → `GET /health` cada 10 min, de lunes a sábado de 07:00 a 19:00 en Lima (P-03), que ya está en `worker/src/index.ts` | Cron de GitHub Actions: en un repo privado, ~3 900 corridas al mes gastan buena parte de los 2 000 min gratis (<https://docs.github.com/en/billing/concepts/product-billing/github-actions>, 2026-10-08), y su hora de ejecución no es puntual | E1: con el cron activo, `cold.ts` no debe ver instancias nuevas dentro de la ventana |
| Neon despierto | **Sin keep-alive**: escala a cero a los 5 min y eso no se puede desactivar | Tenerlo despierto 24/7 con 0,25 CU consume ≈ 186 CU-h/mes, y el plan da **100 CU-h** (<https://neon.com/pricing>, 2026-10-08). Por eso el keep-alive de Render **no toca la BD** | E2: el frío de Neon (`dbconn`) se suma al primer request de cada sesión |
| Respaldo (RNF-14) | **GitHub Actions** diario: `pg_dump` → B2 (bucket privado aparte, con regla de ciclo de vida para la retención) | Render no tiene cron gratis, el cron de Vercel Hobby no puede correr `pg_dump` y un Worker tampoco | E6: restauración completa medida desde el dump de la nube |
| LLM y frontend | Groq. SPA estática **en el mismo proyecto de Vercel que la API**, con un solo origen (D-13; fuera del lab) | Cloudflare estático con la API en `*.vercel.app`: la cookie de BetterAuth sería de terceros (D-13) | — |

### Estrategias operativas y su riesgo (son riesgos, nunca garantías)

| Estrategia | Cuota que consume | Riesgo |
|---|---|---|
| Keep-alive de Render en el horario del museo (solo si D-11 = Render) | ≈ 312 h/mes de las **750 h gratis por workspace** (*"Render grants 750 Free instance hours to each workspace per calendar month"*, <https://render.com/docs/free>, 2026-10-08), más 15 min de cola por día. Usa 1 de los 5 Cron Triggers de la cuenta | Render no prohíbe ni avala los pings. *"Render might restart a Free web service at any time"*. Fuera de la ventana, el primer acceso tarda *"about one minute"*. Un segundo servicio Free en el mismo workspace comparte las 750 h |
| Neon escala a cero | 100 CU-h/mes por proyecto. Con uso en horario, el peor caso es ~12 h × 26 días × 0,25 CU ≈ 78 CU-h | Si se agota, la BD queda suspendida hasta el mes siguiente. Se verifica con `bench/neon-usage.ts` después de E1 |
| Ancho de banda de Render | 5 GB/mes en Hobby | **Sin medio de pago, Render suspende los servicios hasta el mes siguiente** en vez de cobrar. Para RNF-13 es mejor que un cobro, pero es una caída. E7 lo proyecta |
| Respaldo por GitHub Actions | ~2 min/día ≈ 60 de los 2 000 min/mes de un repo privado | El cron de GitHub puede retrasarse. El respaldo depende de la cuenta dueña del repo (P-01) |
| Embeddings en Workers AI | Reindexar 20 000 piezas ≈ 0,92 M tokens ≈ 990 de las **10 000 neuronas/día** (bge-m3: 1 075 neuronas por M de tokens) | Al pasarse, *"further operations will fail with an error"*: falla, no cobra (<https://developers.cloudflare.com/workers-ai/platform/pricing/>, 2026-10-08) |
| Fotos y respaldos en B2 | **10 GB gratis** (*"First 10GB storage is always free"*); egress gratis hasta 3× el almacenamiento promedio y **gratis hacia Cloudflare** (socio de egress); las llamadas de clase A, B y C son gratis y las de clase D tienen 2 500 gratis por día (<https://www.backblaze.com/cloud-storage/pricing>, 2026-10-08). Hoy (P-06): ~3 GB de fotos, ~0,15 GB de miniaturas y ≤ 1 GB de dumps (≈ 13 retenidos); crece ~1 GB/año, así que **llega a 10 GB en 5 o 6 años** | Sin topes, *"unlimited charges can accrue"*, y **sin tarjeta no se pueden editar los topes** (*"Debe introducir una tarjeta de crédito aquí antes de poder editar sus límites"*, observado por el arquitecto el 2026-10-08). La doc no dice qué pasa al pasar los 10 GB sin tarjeta. **Mitigación de diseño:** (1) la clase D es de notificaciones de eventos (<https://www.backblaze.com/docs/cloud-storage-data-caps-and-alerts>), que no se usan; (2) A, B y C son gratis; (3) la lectura pasa por Cloudflare (egress gratis); (4) **la API rechaza subidas por encima de 8 GB** de fotos y miniaturas (HTTP 507), y el ciclo de vida acota los respaldos. Así lo único que podría cobrar (almacenamiento > 10 GB) no se alcanza |

## Preguntas de personas o institución

| ID | Pregunta | Respuesta del arquitecto (2026-10-08) | Qué cambia |
|---|---|---|---|
| P-01 | ¿A nombre de quién quedan las cuentas de producción y quién lee los avisos? | **Cuentas institucionales del museo** (del jefe del museo y de sus colaboradores), configuradas **en vivo con ellos**. Solo en el peor caso, cuentas del arquitecto (una que no use como dev). El respaldo depende de que alguien lea los avisos, y eso **se documenta** | El producto necesita un **runbook de aprovisionamiento** repetible (los scripts de `infra/` son la base) y una lista de quién recibe cada aviso (fallo del respaldo en GitHub, cuota de Neon, ancho de banda o pausa del runtime, topes de B2). Pesa en P-05: Vercel Hobby no tiene colaboración en equipo |
| P-02 | Si R2 pide tarjeta, ¿quién la pone? | **R2 pidió tarjeta. Se reabre el almacenamiento de objetos** | D-12: B2 por descarte |
| P-03 | Horario del personal | **El propuesto**: lunes a sábado de 07:00 a 19:00 (Lima) | La ventana del keep-alive queda como está (solo aplica con Render) |
| P-04 | ¿3 s o 5 s? | **5 s** | D-08 cerrada. **Hay que corregir la ERS v2 (§3.2.1)**, que dice 3 s: es tarea del grupo |
| P-05 | **Vercel Hobby es *"non-commercial personal use only"*** y no tiene colaboración en equipo. ¿Lo aceptan para un sistema institucional del museo? | **A: se acepta con el riesgo documentado** y E1 mide Render y Vercel | D-11 puede ir a Vercel. Si alguien cobra por mantener el sistema, deja de calificar para Hobby: pasar a Pro (de pago) o volver a Render con el mismo código |
| P-06 | ¿Cuánto pesan **hoy** las fotos reales (P-07 dice < 10 GB) y cuánto crecen por año? | **~3 GB hoy, ~1 GB por año** (estimado) | Con miniaturas y dumps, ~4 a 4,5 GB hoy: caben en los 10 GB de B2 por 5 o 6 años. La API tiene un tope de 8 GB para fotos y miniaturas. Al acercarse: guardar una versión de consulta comprimida o mover los respaldos a otro proveedor |

## Decisiones del arquitecto

| ID | Decisión | Estado |
|---|---|---|
| D-10 | Cloud Run fuera del lab y del stack | **Cerrada por el arquitecto** (2026-10-08) |
| D-08 | Umbral de RNF-04 | **Cerrada por el arquitecto: 5 s** (2026-10-08) |
| D-11 | Runtime: Render Free vs Vercel Hobby | **Cerrada: Vercel Hobby** (2026-10-08; E1 medido en los dos runtimes, P-05 = A). Render queda como plan B con el mismo código. Ver "Cierre" en D-11 |
| D-12 | Almacenamiento de objetos (reabierta porque R2 pidió tarjeta) | **Cerrada**: Backblaze B2 (visto bueno del arquitecto, 2026-10-08). El alta no pidió tarjeta; cuenta en `us-east-005` |
| D-14 | Respaldo de las fotos (RNF-14, archivos) | **Cerrada por el arquitecto: solo versionado en B2**, con el riesgo aceptado de perder la cuenta o el proveedor (2026-10-18). Ver D-14 |
| D-13 | Dónde va el frontend | **Cerrada por el arquitecto: mismo proyecto de Vercel que la API** (2026-10-18). Ver D-13 |
| D-02 | Embeddings | **Cerrada por descarte**: Workers AI (2026-10-08) |
| D-03 | BD | **Cerrada por descarte**: Neon; E2b solo si E2 la reabre (2026-10-08) |
| D-04 | Vectorial | **Cerrada por descarte**: pgvector; E3-B no se corre (2026-10-08) |
| D-05 | Segundo plano | **Cerrada por descarte** (2026-10-08). Render: `worker_thread` + `PARSE_IN_WORKER=1`. Vercel: importación dentro del request (`IMPORT_MODE=inline`), parseo en `worker_thread` y retoma al consultar el lote |

### D-11: Runtime, Render Free vs Vercel Hobby (consultado el 2026-10-08)

Vercel no entró en el primer descarte; fue una omisión del agente. Pasa los filtros técnicos y de costo: no pide tarjeta, y en Hobby *"you will have to wait until 30 days have passed before you can use the feature again"*, o sea que se pausa en vez de cobrar (<https://vercel.com/docs/plans/hobby>).

| | Render Free | Vercel Hobby (Functions con Fluid compute) |
|---|---|---|
| CPU y RAM | 0,1 CPU, 512 MB | **1 vCPU, 2 GB** (<https://vercel.com/docs/functions/limitations>) |
| Arranque en frío | Spin-up de *"about one minute"* tras 15 min sin tráfico → **keep-alive obligatorio** | Arranque en frío de función (por medir en E1). **Sin keep-alive** |
| Cuota mensual | 750 h de instancia, 5 GB de ancho de banda | **4 h de CPU activa**, 360 GB-h de memoria provisionada, 1 M de invocaciones, 100 GB de transferencia (<https://vercel.com/docs/plans/hobby>). La espera de E/S (BD, embeddings) no cuenta como CPU activa |
| Al pasarse | Suspende los servicios hasta el mes siguiente | Pausa la función hasta que pasen 30 días |
| Duración y tamaño de request | Sin límite práctico | **300 s como máximo; cuerpo de 4,5 MB como máximo** (`FUNCTION_PAYLOAD_TOO_LARGE`) |
| Región | Virginia | `iad1` (Washington D. C.) por defecto: co-ubicada con Neon `us-east-1` |
| Segundo plano | `worker_thread` en el proceso (D-05) | Dentro del request: con 1 vCPU, la importación de 4 380 filas debería tardar pocos segundos (por medir). También existe `waitUntil` y Vercel Workflows (50 000 eventos/mes en Hobby) |
| Despliegue | Dockerfile del repo | Sin Dockerfile: la app Hono se exporta como función. Rompe la regla de "un solo Dockerfile", pero el código de la app es el mismo |
| **Términos** | Sin restricción de uso | ***"Hobby teams are restricted to non-commercial personal use only."*** Comercial = *"financial gain of anyone involved in any part of the production of the project, including a paid employee or consultant writing the code"* (<https://vercel.com/docs/limits/fair-use-guidelines>). Hobby **no tiene funciones de colaboración en equipo** |

Qué cambia en la arquitectura si gana Vercel:
1. Desaparece el keep-alive (y el Cron Trigger).
2. **El Excel no puede subirse a la API** si pasa de 4,5 MB (el real de 4 380 filas pesa 2,2 MB; uno de 20 000 filas pesaría ~10 MB). Se sube con URL prefirmada a B2 y la API lo lee desde ahí. Esto revierte la decisión del agente de guardar el archivo en `import_file`.
3. RNF-19: no hay "reanudar al arrancar". El *lease* vencido se retoma en el siguiente request de importación, o con el cron diario de Vercel Hobby.
4. La CPU activa de 4 h/mes es la cuota que manda: hay que medir cuánta consume el login (scrypt) y la importación.

**Verificación pedida por el arquitecto (2026-10-08, <https://vercel.com/docs/functions/limitations> y <https://vercel.com/docs/plans/hobby>):**
- **No hay límite de CPU por request** en Hobby. El de 10 ms de CPU por request es de Cloudflare Workers, no de Vercel. Cada invocación tiene **2 GB / 1 vCPU** y hasta **300 s** (*"Hobby: 300s default and maximum"*). Lo que se acota es el **total del mes: 4 CPU-hrs de CPU activa**, y la espera de E/S no cuenta (*"Waiting for I/O (e.g. calling AI models, database queries) does not count towards active CPU time"*).
- **No obliga a usar Next.js.** Vercel soporta Hono *"with zero-configuration"* (<https://vercel.com/docs/frameworks/backend/hono>) y cualquier función de Node. Next.js solo agrega ventajas al frontend, y el frontend es una SPA estática (D-13).
- **El límite de 4,5 MB vale también para la respuesta** (*"request body or the response body"*), salvo en streaming (*"streaming functions, which don't have this limit"*, <https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions>). El .xlsx de 20 000 piezas pesa ~4,5 MB (E8), así que **las exportaciones salen en streaming** (el CSV y el PDF ya lo estaban; el .xlsx se cambió).

**Lectura del agente:** en lo técnico, Vercel es mejor para RNF-04 y RNF-05 (10× la CPU y sin spin-up). La duda es institucional: el proyecto no es comercial *hoy* (nadie cobra por escribirlo y el museo no busca lucro con él), pero (a) "personal" choca con una cuenta institucional del museo con colaboradores (P-01), y (b) si en el futuro alguien cobra por mantenerlo, deja de calificar para Hobby y hay que pasar a Pro (de pago) o migrar. Opciones para P-05:
- **A. Aceptar Vercel con ese riesgo documentado** (opcional: pedir confirmación por escrito a Vercel Support, como sugiere su doc). E1 mide Render y Vercel.
- **B. Descartar Vercel por términos.** E1 solo verifica Render, como estaba.

**Cierre (2026-10-08, E1 medido desde Lima con los dos runtimes en `ec938a0`; `results/RESULTS.md` E1, E8 y la matriz final):**
- **Vercel Hobby queda elegido.** Cumple todas las condiciones: p95 de 252 a 289 ms en caliente, p95 ≤ 331 ms durante una importación, peor frío de 2,7 s y CPU activa proyectada en ~5 % de las 4 h/mes.
- **Render Free también cumple con el umbral de 5 s** (p95 de 147 a 183 ms, ≤ 2,6 s durante el parseo y frío de 1,3 s), pero solo si tiene keep-alive (spin-up de *"about one minute"*). Con 0,1 CPU, además, exporta e importa de 3 a 7 veces más lento. Queda como **plan B documentado con el mismo código**, para usarlo si Vercel deja de calificar (términos de Hobby, P-05) o pausa la función.
- **Desaparece el keep-alive** del stack (y el Cron Trigger del Worker), y con él el consumo de las 750 h de Render.
- Lo reabriría: la CPU activa medida en producción por encima del 50 % de las 4 h, que alguien cobre por mantener el sistema, o que Vercel cambie su capa Hobby.

### D-12: Almacenamiento de objetos (reabierta, consultado el 2026-10-08)

R2 pidió tarjeta al activarlo (observado por el arquitecto el 2026-10-08), y eso choca con el mismo criterio que descartó Cloud Run. Filtros: sin tarjeta, ≥ 10 GB (P-07), buckets privados (RF-50) y API S3 (para firmar con `aws4fetch`, que ya usan la API y los respaldos).

| Opción | Sin tarjeta | Capacidad gratis | Veredicto |
|---|---|---|---|
| Cloudflare R2 | **No**: la pide al activarlo | 10 GB | Descartada |
| **Backblaze B2** | Sí, según su página de alta (*"no credit card required"*, <https://www.backblaze.com/b2/sign-up.html>). Se confirma en el paso B2 | **10 GB**; egress gratis hacia Cloudflare | **Elegida por descarte** |
| Vercel Blob (Hobby) | Sí | 1 GB | Descartada: no caben las fotos |
| Supabase Storage (Free) | Sí | 1 GB, con pausa semanal | Descartada: no caben las fotos |
| AWS S3, GCS, Azure Blob | No | — | Descartadas |

Hechos de B2 que importan (<https://www.backblaze.com/cloud-storage/pricing>, <https://www.backblaze.com/docs/cloud-storage-create-and-manage-buckets>, <https://www.backblaze.com/docs/cloud-storage-data-regions>, consultados el 2026-10-08):
- Los buckets **privados** no exigen nada. Los **públicos** sí piden historial de pago o un pago con tarjeta, pero RF-50 prohíbe los públicos de todos modos.
- La región se elige **al crear la cuenta y no se puede cambiar**: hay que elegir **US East** (Reston, Virginia), co-ubicada con Neon y el runtime.
- El egress hacia Cloudflare es gratis, así que el Worker de medios (Cloudflare) puede leer de B2 sin gastar la franquicia de 3×.
- Hay topes diarios (Caps & Alerts) para almacenamiento y clases A, B y C, con alertas al 75 % y al 100 %. **La clase D no se puede limitar**, y no está documentado qué hace B2 al pasarse una cuenta sin tarjeta. Se verifica en el alta.
- El texto que trajo el arquitecto de otra fuente (asistente externo) coincide en lo principal. Las cifras de arriba están verificadas en las páginas oficiales; lo que esas páginas no dicen está marcado como "por verificar".

Qué cambia en el código (detalle en el handoff): la API (`api/src/routes/media.ts`), los respaldos (`infra/backup/*.ts`) y el bench (`bench/media.ts`) pasan del endpoint fijo de R2 a uno configurable (`S3_ENDPOINT`). El Worker deja el binding `MEDIA` de R2 y firma GET/PUT contra B2 con `aws4fetch`. Las miniaturas con el Images binding de Cloudflare hay que confirmarlas sin tarjeta; si no se puede, se generan en el navegador al subir.

### D-14: Respaldo de las fotos con el versionado de B2 (cerrada por el arquitecto, 2026-10-18)

RNF-14 (exigible) pide respaldar *"la base de datos y los archivos"*, y su origen (RNF-024 del catálogo v1.2) nombra *"fallas del servicio, corrupción o borrados accidentales masivos"*. El arquitecto eligió cubrir los archivos **solo con el versionado de B2**, sin una segunda copia en otro proveedor.

- **Lo que ya da B2, sin configurar nada:** *"By default, Backblaze B2 retains all of the files that you upload and all of the different versions"*. Un `DeleteObject` sin `versionId` solo agrega un marcador de borrado (la versión anterior sigue ahí), y sobrescribir crea una versión nueva. El borrado permanente de una versión (`b2_delete_file_version`) exige la capacidad `deleteFiles`; ocultar (`b2_hide_file`) entra en `writeFiles` (<https://www.backblaze.com/docs/cloud-storage-lifecycle-rules>, <https://www.backblaze.com/docs/cloud-storage-application-key-capabilities>, <https://www.backblaze.com/apidocs/s3-delete-object>, consultadas el 2026-10-18).
- **Diseño:**
  1. **Las claves de la API y del Worker no llevan `deleteFiles`.** RNF-10 ya prohíbe el borrado físico por usuarios funcionales, así que la app nunca necesita borrar un objeto de forma permanente. Si la API se equivoca o le roban la clave, a lo sumo oculta archivos.
  2. **Regla de ciclo de vida para las fotos** (prefijo `c/`): `daysFromHidingToDeleting = 90`. Un borrado o una sobrescritura se puede deshacer durante 90 días, y el espacio que ocupan las versiones viejas queda acotado. Sin esta regla se guardarían para siempre y llenarían la cuota.
  3. **Restauración:** un script con una clave aparte, que sí tiene `deleteFiles` y vive solo en el gestor de secretos y en el runbook (P-01), lista las versiones del prefijo, quita los marcadores de borrado posteriores a una fecha o recupera la versión previa, y verifica el resultado contra `media_object`.
  4. **Criterio de RNF-14:** antes de la entrega final se documenta una restauración completa (BD con `restore-test.ts` y fotos con el script del punto 3).
- **Cuota:** las versiones ocultas *"count as part of your Backblaze B2 storage amount"* y no entran en el tope propio de 8 GB, que solo suma `media_object`. Con RNF-10, los borrados son raros.
- **Riesgo aceptado:** las fotos y los dumps de la BD quedan **en la misma cuenta y el mismo proveedor**. Perder la cuenta, una suspensión, un cambio de la capa gratuita o que su titular borre el bucket se lleva las fotos sin copia. La BD sí conserva una segunda fuente, que es Neon en vivo.
- **Alternativas presentadas:**
  - **Koofr Free**: 10 GB *"Free forever"* y *"No credit card required"*, <https://koofr.eu/pricing/>, 2026-10-18; rclone semanal desde Actions, cifrado en el cliente. Era la recomendada.
  - **Google Drive del museo**: 15 GB compartidos con Gmail y Fotos; OAuth propio y publicado para que el permiso no venza a los 7 días, <https://rclone.org/drive/>.
  - **Una descarga a un medio del museo**: choca con RNF-13, *"sin depender de infraestructura propia del museo"*.
- **Se reabre si** la evaluación del curso no acepta el versionado como respaldo de archivos, o si aparece un problema con la cuenta de B2. La respuesta prevista es la segunda copia en Koofr: un job semanal con `rclone sync --backup-dir`, cifrado con `rclone crypt` y con una papelera de 90 días.

### D-13: Frontend en el mismo proyecto de Vercel (cerrada por el arquitecto, 2026-10-18)

Reemplaza "estático en Cloudflare". La SPA se sirve como estático del mismo despliegue de Vercel (`.vercel/output/static`), con la API en `/api/*`.
- **Por qué:** con la SPA en Cloudflare y la API en `*.vercel.app`, la cookie de sesión de BetterAuth es de terceros. Con un solo origen es de primera parte, la API no necesita CORS y no depende de que el museo tenga dominio (P-01). Cierra el tema "autenticación entre dominios" (informe 5.8).
- **Costo:** lo estático no gasta CPU activa, y una SPA de cientos de KB por visita es una fracción mínima de los 100 GB de transferencia de Hobby (<https://vercel.com/docs/plans/hobby>, 2026-10-09). No se midió.
- **Consecuencias en el código:** todas las rutas de la API bajo `/api` (hoy solo auth lo está). El Worker de medios sigue en otro origen sin problema, porque usa un token en la URL y no cookies; su `ALLOWED_ORIGINS` lleva el origen de la SPA.
- **Plan B:** si la API pasa a Render, un `rewrites` de Vercel hacia Render mantiene el mismo origen, o Hono sirve la SPA con `serveStatic`.
- **Descartadas:** dominio propio común (depende de P-01), proxy desde un Worker de Cloudflare (una pieza más) y token *bearer* (expuesto al JavaScript de la página).
- **Se reabre si** los términos de Hobby obligan a dejar Vercel, o si el museo consigue un dominio propio: con `app.` y `api.` del mismo sitio, la SPA podría volver a Cloudflare sin perder la cookie de primera parte.

### D-10: Cloud Run descartado (2026-10-08)

Lo decidió el arquitecto. La capa gratuita de Cloud Run exige una cuenta de facturación *"Paid or Free Trial [...] active and in good standing"* (<https://docs.cloud.google.com/free/docs/free-cloud-features>, consultada el 2026-10-08) y deja expuesto a cobros por exceso. Gestionar esa cuenta con un museo sin personal de TI no es viable y choca con RNF-13. Consecuencias: D-07 (cuenta de GCP) y E5 (presupuesto y corte automático) dejan de aplicar, y H3 sale de los pasos humanos. El código de GCP (`infra/gcp/`, `infra/billing-killswitch/`, `bench/cloudrun-usage.ts` y los modos `cloud_tasks`, `cloud_run_job` y `after_response`) se queda en el repo sin usar, como evidencia de la alternativa evaluada.

### D-08: Umbral de RNF-04 (cerrada: 5 s, 2026-10-08)

El arquitecto eligió **5 s**. Los veredictos de E1, E3 y E8 se dan contra 5 s. Las tablas siguen mostrando también la columna de 3 s, como dato. **Pendiente del grupo:** corregir la ERS v2 §3.2.1, que dice 3 s.

Antecedente: la ERS v2 (`internals/04.[Proyecto].ERS_MATP_Final.v2.docx`, §3.2.1) dice **"en menos de 3 segundos"**. El catálogo consolidado (`internals/Museo.CatalogoRequisitosConsolidado.vFinal.xlsx`, hoja "Requisitos no funcionales") y `AGENTS.md` dicen **5 s**. Cada tabla de E1 muestra el p95 con un ✓/✗ para los dos umbrales (`bench/lib/scenarios.ts`, `THRESHOLDS_MS`). Al cerrarlo hay que corregir el documento que quede mal.

### D-02: Proveedor de embeddings (evidencia del descarte, consultado el 2026-10-08)

Datos que pesan: el texto a embeber de las 20 000 piezas suma ≈ **0,92 M tokens** (medido con `embed-build`: ~46 tokens por pieza). Groq **no ofrece embeddings** (lista de modelos en <https://console.groq.com/docs/models>, consultada el 2026-10-08), así que hace falta otro proveedor sí o sí.

| Opción | Capa gratuita | Tradeoff |
|---|---|---|
| **A. Cloudflare Workers AI**, `@cf/baai/bge-m3` (multilingüe, 1 024 dims) | 10 000 neuronas/día; bge-m3 cuesta 1 075 neuronas por M de tokens, o sea ≈ 9 M tokens/día. Al pasarse **falla, no cobra** (<https://developers.cloudflare.com/workers-ai/platform/pricing/>, consultada el 2026-10-08) | Misma cuenta que el Worker de medios: un proveedor menos. Cloudflare **no entrena** con el contenido (<https://developers.cloudflare.com/workers-ai/platform/privacy/>). Una reindexación completa usa ~10 % de la cuota diaria. Contras: 1 024 dims fijas; medido en local, 256 dims ocupan 49 MB con HNSW, y 1 024 dims ≈ 4× (ver E7) |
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
| D-06 | Región | 2026-10-01 | **A. N. Virginia**: Neon `aws-us-east-1`, Render Virginia (o Vercel `iad1`), B2 US East |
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

- **Cuentas institucionales y aprovisionamiento en vivo** (P-01): el producto necesita un runbook que levante todo desde cero en las cuentas del museo, más una tabla de avisos con su destinatario (fallo del respaldo en GitHub, cuota de Neon, pausa o suspensión del runtime, topes de B2). Sin personal de TI, un aviso que nadie lee equivale a no tener respaldo.
- **R2 pide tarjeta para activarse** aunque tenga capa gratuita (observado el 2026-10-08). Cualquier servicio "gratis" se valida en el alta real, no en la página de precios.
- **Si el runtime es Vercel, el Excel no puede pasar por la API** (cuerpo máximo de 4,5 MB): se sube a B2 con URL prefirmada. Lo mismo para cualquier **respuesta** de más de 4,5 MB: va en streaming.
- **Una URL prefirmada de `aws4fetch` firma solo `host`** si no se pide otra cosa, y entonces B2 acepta cualquier tipo y tamaño (probado el 2026-10-08). Con `allHeaders` se firman `content-type` y `content-length`, y B2 responde 403 si no coinciden. Sin eso, un usuario con una URL válida puede subir un archivo de cualquier tamaño y saltarse el tope.
- **Cloudflare Images pide suscripción** incluso en la capa gratuita (observado el 2026-10-08): las miniaturas se hacen en el navegador.
- **B2 sin tarjeta no deja editar los topes** (Caps & Alerts) y no documenta qué hace al pasar los 10 GB gratis. El producto necesita su propio tope de almacenamiento (la API del lab rechaza por encima de 8 GB).

- **Reintentar la lectura del Excel desde B2**: en Render, 1 de 4 importaciones dio 500 (`TypeError: terminated` de undici), porque la descarga del objeto se cortó a mitad de camino (2026-10-08). Falló antes de crear el lote, así que no dejó datos a medias, pero el usuario vería un error. El producto debe reintentar esa lectura (o leerla en streaming con reintento) antes de responder.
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
- 2026-10-08: tras D-12, el acceso a objetos pasa a un **endpoint S3 configurable** (`S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_*`) con el mismo `aws4fetch` que ya se usaba; el Worker deja el binding de R2. Las variables `R2_*` quedan sin uso.
- 2026-10-08: la línea anterior sobre los buckets R2 con pista `enam` queda sin efecto (D-12). En B2 la región es de la cuenta: US East.
- 2026-10-08: `S3_ENDPOINT` sale de `b2_authorize_account` (`s3ApiUrl`), sin paso humano: `https://s3.us-east-005.backblazeb2.com`. Buckets `allPrivate` creados por `infra/b2/setup.ts` (API nativa, idempotente).
- 2026-10-08: **Vercel se despliega con la Build Output API** (`infra/vercel/build-output.mjs` + `vercel deploy --prebuilt`): tsc + dependencias de producción con el lockfile, igual que el Dockerfile. La detección de framework no sirve porque el workspace se llama `api/` y Vercel trataría esa carpeta como funciones sueltas. Entrada: `api/src/vercel.ts` (`getRequestListener` de `@hono/node-server`). Función de 56 MB (límite 250 MB).
- 2026-10-08: **un solo camino de subida del Excel** en los dos runtimes: `POST /imports/upload-url` → PUT a B2 (`imports/`, se borra a los 7 días) → `POST /imports {key}`. El multipart queda solo para local sin S3. El archivo se sigue copiando a `import_file` para que el pipeline no cambie.
- 2026-10-08: **RNF-19 sin "arranque" (Vercel):** `GET /imports/:id` retoma el lote si el lease venció (`RESUME_ON_READ=1`). El lease impide que dos runners apliquen a la vez. Probado en local: corte en el bloque 3 de 9, retomado al consultar, 4 380 filas, invariantes OK.
- 2026-10-08: en Vercel, `IMPORT_MODE=inline` (dentro del request, hasta 300 s) y `PARSE_IN_WORKER=1`, porque Fluid compute comparte la instancia entre requests concurrentes.
- 2026-10-08: el Worker sube a B2 en streaming con `FixedLengthStream` (S3 exige `Content-Length`) y `x-amz-content-sha256: UNSIGNED-PAYLOAD`. B2 lo acepta, y responde a `Range` (206) e `If-None-Match` (304). Probado contra B2 real el 2026-10-08.
- 2026-10-08: tope propio de fotos y miniaturas `MEDIA_QUOTA_BYTES` = 8 GB (suma de `media_object.bytes`; HTTP 507 al pasarse). Deja ~2 GB para respaldos e importaciones.
- 2026-10-08: respaldos en `pg/daily/` siempre y en `pg/weekly/` los domingos (copia del lado del servidor). Ciclo de vida: diarios ocultos a los 7 días y semanales a los 28, borrados 1 día después.
- 2026-10-08: **el frío se provoca en vez de esperarlo** (`bench/cold-forced.ts`): Neon se apaga por su API (`endpoints/:id/suspend`); Vercel, con un despliegue nuevo; Render, con `restart`. Reemplaza la tarde de `cold.ts`, que el arquitecto no puede hacer. Lo que se pierde es ver el keep-alive de Render funcionando varias horas, y con Vercel no hay keep-alive.
- 2026-10-08: el veredicto de E1, E3 y E8 es contra 5 s (D-08); 3 s queda como dato informativo (`bench/lib/scenarios.ts`).
- 2026-10-08: **Neon recreado en `aws-us-east-1`** por API (proyecto `mapache-lab-use1`, PG 18). El primero (`mapache-lab`) había quedado en `aws-us-east-2` (Ohio), contra D-06, y estaba vacío. `.env` apunta al nuevo; el viejo sigue en la cuenta, vacío y apagado (borrarlo es decisión del arquitecto).
- 2026-10-08: los scripts de `infra/` ya no hacen `source .env`: las URL de Neon traen `&` y el shell cortaba la línea. `infra/lib.sh` se relanza con `infra/with-env.mjs` (`util.parseEnv`, el mismo parser de `bench/lib/env.ts`); ningún valor pasa por el shell ni por `eval`.
- 2026-10-08: **alcance recortado** a lo que decide D-11 (arquitecto): en la nube se mide solo el runtime (Vercel y Render). E3, E4, E6, E9 y el RNF-19 en la nube quedan con su validación local (mismo código, B2 real) y se declaran así en RESULTS. E6: según el arquitecto, el respaldo tiene muchos caminos gratis y no condiciona el stack.
- 2026-10-08: `bench/cpu-sample.ts` mide la CPU por operación (Server-Timing `cpu`, secuencial) para proyectar contra las 4 CPU-h/mes de Vercel.
- 2026-10-08: el `restart` de Render es sin corte (la instancia vieja responde hasta que la nueva pasa el health check), así que `cold-forced.ts --runtime-cold` ahora espera a que cambie el `instance id` en vez de dormir 5 s. La corrida anterior al cambio queda en el CSV con `runtime_cold=0` y no cuenta.
- 2026-10-08: `bench/cpu-sample.ts` no se corrió en Render: no hay cuota de CPU que proyectar y no cambia D-11.
- 2026-10-08: el servicio de Render se creó por API después de que el arquitecto vinculara GitHub desde el dashboard de Render. La GitHub App ya tenía acceso, y lo que faltaba era ese vínculo del lado de Render. El servicio que se creó en el dashboard (`srv-db46jgvlot8c73808ajg`, Oregon, `main`) no se usaba: su build falló porque buscó `./Dockerfile`. Se borró por API con la orden del arquitecto (2026-10-08).
- 2026-10-18: el workflow `backup-postgres` de `main` se **desactivó** (`gh workflow disable`, a pedido del arquitecto). Desde el 2026-10-09 fallaba a diario con *"Falta DATABASE_URL_DIRECT"*, porque el repo no tiene secretos cargados: nunca hizo un respaldo. El archivo sigue en `main` como plantilla y se reactiva con `gh workflow enable backup-postgres`.
- 2026-10-18: se **borró el proyecto viejo de Neon** `mapache-lab` (`holy-silence-56788668`, `aws-us-east-2`, solo la base vacía de 31,7 MB) por orden del arquitecto. Queda únicamente `mapache-lab-use1`.
- 2026-10-19: el modelo C4 vive en `docs/architecture/c4/` como proyecto LikeC4, fijado en la versión **1.59.4** con `npx`, sin dependencia instalada (`npm run c4`, `c4:validate` y `c4:png`). Las imágenes se exportan a `internals/c4/`, fuera de git. La guía está en `c4/AGENTS.md`. El runbook, todavía borrador, está en `docs/architecture/runbook.md`.
- 2026-10-19: **E6 con datos de la nube**, por script desde Lima: un dump de Neon (PostgreSQL 18.6) de 18,2 MB, subido a B2 en 2,1 s, se restauró completo en 4,6 s con `pg_restore` 17.11 y en 5,4 s con 18.6. Pasaron conteos, FTS y columnas generadas (informe, A.8). La sospecha de que `pg_restore` 17 no leería un dump de 18 era falsa. Aun así, el servicio `restore` de `docker-compose.yml` pasó a `pgvector/pgvector:pg18`, porque PostgreSQL no garantiza esa compatibilidad. El servicio `db` sigue en 17: cambiarlo obliga a recrear su volumen. `backup.ts` ya no registra el host de Neon en los crudos.
- 2026-10-19: **el lab se cierra.** `docs/` pasa a la rama `dev` (creada desde `main`), donde sigue el diseño del producto. Las D-xx y P-xx de este archivo quedan congeladas, y las decisiones nuevas se registran en `dev`.
