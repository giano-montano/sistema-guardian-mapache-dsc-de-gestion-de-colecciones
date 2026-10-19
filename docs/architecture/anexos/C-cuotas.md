# Anexo C: presupuesto de cuotas gratuitas

Anexo de [`../informe-laboratorio.md`](../informe-laboratorio.md). Cada fila lleva:
- el límite de la capa gratuita;
- el consumo proyectado para el museo (7 usuarios reales, techo de diseño de 10 concurrentes y 20 000 piezas);
- **qué pasa al agotarse**, que es lo que decide el riesgo;
- la fuente y su fecha.

Las cuotas valen a la **fecha de consulta (2026-10-08)**. Hay que revalidarlas al crear las cuentas institucionales (P-01).

## C.1 Tabla de cuotas

| Proveedor y cuota | Límite gratuito | Proyección | Margen | Al agotarse | Fuente |
|---|---|---|---|---|---|
| **Vercel Hobby:** CPU activa | 4 h/mes por **cuenta** (la espera de E/S no cuenta) | ≈ 12 min/mes (cota superior; domina el arranque en frío) | ~95 % libre | **Pausa la función** hasta que pasen 30 días | <https://vercel.com/docs/plans/hobby> |
| Vercel Hobby: transferencia | 100 GB/mes | Unos KB por consulta y ≤ 5,2 MB por exportación | Órdenes de magnitud | ídem | ídem |
| Vercel Hobby: invocaciones | 1 M/mes | ≈ 18 000 consultas/mes más medios y logins | Amplio | ídem | ídem |
| Vercel Hobby: memoria provisionada | 360 GB-h/mes (2 GB fijos en Hobby: ~180 h de instancia activa). **La espera de E/S sí cuenta** | ≈ 1,4 GB-h/mes, cota pesimista sin solapamiento: 17 710 consultas × 0,05 s (tiempo de app medido, A.3) + 462 fríos × 2,7 s + logins, importaciones y exportaciones ≈ 0,7 h × 2 GB. Con 1 000 llamadas a Groq de 10 s: < 2 % | ~99 % libre (estimado, no medido en el panel) | ídem | <https://vercel.com/docs/functions/usage-and-pricing> (2026-10-09) |
| Vercel Hobby: despliegues | 100/día por cuenta | Pocos al día | Amplio | Se bloquean los despliegues | ídem |
| Vercel: límites por request | 300 s; 4,5 MB de cuerpo (request y respuesta, salvo streaming); 1 vCPU y 2 GB | Importación de 20 000 filas: 11,4 s. RSS pico: 428 MB | 4 % del tiempo; 21 % de la RAM | Error 413 o timeout (de diseño, no de cuota) | <https://vercel.com/docs/functions/limitations> |
| **Neon Free:** almacenamiento | 1 GB por proyecto | ≈ 360 MB con bge-m3 (≈ 260 MB con `halfvec`) | ~64 % libre | Escrituras bloqueadas (por verificar en la doc) | <https://neon.com/pricing> |
| Neon Free: cómputo | 100 CU-h/mes por proyecto; escala a cero a los 5 min (no se puede desactivar) | Modelo: ≤ 78 CU-h (12 h × 26 días × 0,25 CU). **No medido** | ~22 % en el peor caso | **BD suspendida hasta el mes siguiente** | <https://neon.com/pricing>, <https://neon.com/docs/introduction/plans> |
| Neon Free: transferencia | 5 GB/mes | Del orden de MB por día de uso | Amplio | BD suspendida | ídem |
| Neon Free: historial de restauración | 6 h | — | — | No es un respaldo: RNF-14 se cubre aparte | ídem |
| **Backblaze B2:** almacenamiento | 10 GB | Hoy ~4 a 4,5 GB (3 GB de fotos, ~0,15 GB de miniaturas, ≤ 1 GB de dumps). Crece ~1 GB/año | Se llena en **5 o 6 años** | **No documentado sin tarjeta.** Los topes (Caps & Alerts) no se editan sin tarjeta. La API corta en 8 GB (HTTP 507) | <https://www.backblaze.com/cloud-storage/pricing> |
| B2: versiones ocultas (respaldo de las fotos, D-14) | Cuentan dentro de los 10 GB (*"count as part of your Backblaze B2 storage amount"*) | Solo las fotos borradas o sobrescritas, durante 90 días (regla de ciclo de vida en `c/`). Con RNF-10 son raras | No entran en el tope propio de 8 GB, que solo suma `media_object` | Lo mismo que el almacenamiento | <https://www.backblaze.com/docs/cloud-storage-lifecycle-rules> (2026-10-18) |
| B2: egress | Gratis hasta 3× el almacenamiento promedio; **gratis hacia Cloudflare** | Las lecturas pasan por el Worker (Cloudflare) | Amplio | Cobro por GB | ídem |
| B2: transacciones | Clases A, B y C gratis; clase D, 2 500/día | La clase D son notificaciones de eventos, que no se usan | — | Cobro | <https://www.backblaze.com/docs/cloud-storage-data-caps-and-alerts> |
| **Cloudflare Workers Free** (Worker de medios) | 10 ms de CPU por invocación | Verificar un HMAC y firmar con SigV4 (el cuerpo pasa en streaming, sin tocarlo). **No medido en la nube** | Sin medir | Error en la invocación | <https://developers.cloudflare.com/workers/platform/limits/> |
| Cloudflare: Cron Triggers | 5 por cuenta | 1, solo con el plan B (keep-alive de Render) | — | — | ídem |
| **Workers AI** (embeddings) | 10 000 neuronas/día; bge-m3 cuesta 1 075 neuronas por M de tokens | Reindexar todo ≈ 0,92 M de tokens ≈ 990 neuronas; una consulta, unos pocos tokens | ~90 % libre el día de una reindexación | **Falla, no cobra** | <https://developers.cloudflare.com/workers-ai/platform/pricing/> |
| **GitHub Actions** (respaldo) | 2 000 min/mes en un repo privado | ~2 min/día ≈ 60 min/mes | ~97 % libre | No corre hasta el mes siguiente | <https://docs.github.com/en/billing/concepts/product-billing/github-actions> |
| **Groq** (LLM, fuera del lab) | `gpt-oss-120b` y `gpt-oss-20b`: 30 RPM, 1K RPD, 8K TPM y 200K TPD. `llama-3.3-70b` y `llama-3.1-8b` aparecen con *Enterprise pricing* | No proyectado (D-09) | — | Error por límite | <https://console.groq.com/docs/models> |
| **Render Free** (solo plan B): horas | 750 h de instancia por **workspace** | El keep-alive en el horario del museo gasta ≈ 312 h | ~58 % libre | Suspende los servicios hasta el mes siguiente | <https://render.com/docs/free> |
| Render Free: ancho de banda | 5 GB/mes de salida | Bajo (las fotos no pasan por la API) | Amplio | *"spins down your workspace's services until the start of the next month"* | <https://render.com/docs/outbound-bandwidth> |

## C.2 Qué pasa al pasarse, ordenado por gravedad para el museo

1. **B2 por encima de 10 GB:** es el **único camino a un cobro** (la doc dice *"unlimited charges can accrue"*). Sin tarjeta no está documentado qué pasa. Lo mitiga un tope propio de la API (8 GB para fotos y miniaturas) y el ciclo de vida de los respaldos.
2. **Neon sin CU-h:** el sistema entero queda sin BD hasta el mes siguiente.
3. **Vercel sin CPU activa:** la API queda pausada 30 días. El plan B es Render, con el mismo código.
4. **Workers AI o Groq:** fallan las funciones de IA y el núcleo sigue funcionando. Por eso la IA tiene que **degradar con elegancia** (RNF-16: servicios desacoplados).
5. **GitHub Actions:** se salta respaldos sin que nadie lo note, salvo que alguien lea el aviso del fallo.

## C.3 Cuotas compartidas: dependen de quién es dueño de la cuenta

- Las 4 h de CPU de Vercel y los 100 despliegues/día son **por cuenta**. En el lab, la cuenta es personal y tiene otros proyectos. En producción debe ser una cuenta **dedicada** del museo (P-01).
- Las 750 h de Render son **por workspace**: un segundo servicio Free las comparte.
- Los 100 CU-h de Neon son **por proyecto**: un entorno de pruebas va en otro proyecto, no en una rama del mismo.
- Los 2 000 min de GitHub Actions son de la **cuenta dueña del repo** del respaldo.
