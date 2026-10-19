# AGENTS.md: laboratorio POC de arquitectura (rama `lab`)

Contexto persistente para cualquier agente o persona que trabaje en este repo. Si algo aquí contradice una instrucción nueva del arquitecto, prevalece la instrucción nueva y se actualiza este archivo.

> **Rama cerrada desde el 2026-10-19.** El lab terminó. `docs/` sigue en la rama `dev`, donde empieza el diseño del producto: aquí solo se corrige evidencia, si hace falta.

## Qué es este repo

Es un laboratorio de **pruebas de concepto** del Grupo 11 (curso 1INF47, PUCP, 2026-2) para el *Sistema de Gestión y Digitalización de Colecciones Museográficas* del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga". **No es el producto.** Su único fin es producir **números medidos, fechados y reproducibles** para el *Documento de Alternativas de la Solución*.

Datos del museo: sin personal de TI, 3 a 7 usuarios reales (se prueba con 10 concurrentes), unas 4 000 piezas hoy y un techo de diseño de 20 000.

## Preguntas que el lab responde

Desde el 2026-10-08 (D-10), el stack sale **por descarte** (`DECISIONS.md` § Stack propuesto): Neon + pgvector + Workers AI + **Backblaze B2** (D-12; R2 pidió tarjeta) + Worker de medios + respaldo por GitHub Actions. El runtime es **Vercel Hobby** (D-11, cerrada el 2026-10-08 con E1 medido en los dos runtimes), con Render Free como plan B medido y con el mismo código (P-05 = A). Sin keep-alive. El umbral de RNF-04 es **5 s** (D-08). El lab **verifica** y mide lo que reabriría cada decisión.

1. Runtime: **Vercel Hobby** (importación dentro del request, retoma al consultar) y **Render Free** (con `worker_thread` y keep-alive) cumplen RNF-04 (5 s), RNF-05 y RNF-19. El frío se provoca por API (`bench/cold-forced.ts`). Cloud Run quedó descartado (D-10).
2. PostgreSQL: **Neon** pasa el filtro excluyente y su frío no tumba RNF-04. Supabase (E2b) solo si eso falla.
3. Vectorial: **pgvector** con embeddings de Workers AI respeta RNF-08/RF-57 y cabe en 1 GB. El servicio aparte (E3-B) solo si no cabe.
4. Verificar dos piezas ya decididas: el **Worker de medios (D2)** y el **patrón de segundo plano** (`worker_thread`).
5. Verificar que los requisitos **exigibles** con impacto en la arquitectura caben en capas gratuitas: respaldo y restauración (E6), cuotas de BD y egress (E7), exportación y búsqueda por atributos (E8), subida de fotos (E9). Alcance decidido el 2026-10-08 (D-09).

## Decisiones cerradas (no se reabren; la evidencia en contra se reporta y se sigue)

- TypeScript sobre Node.js. Autenticación con BetterAuth, con su hash por defecto.
- PostgreSQL. Todo proveedor debe tener **JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish`, CTE recursivas y transacciones**. Este es un filtro excluyente. pgvector no es filtro, solo desempate.
- El LLM es Groq y no se compara ni se mide en el lab (D-09).
- Los embeddings vienen de un proveedor externo gratuito, nunca de un modelo dentro de la API.
- Los objetos van en un almacenamiento compatible con S3: **Backblaze B2**, región US East (D-12, reabierta el 2026-10-08 porque R2 pidió tarjeta). La BD guarda solo referencias. Las imágenes **nunca** son públicas (RF-50).
- D2: un Cloudflare Worker hace de proxy al bucket privado (B2, firmando con S3) y valida un token HMAC/JWT emitido por la API (pieza, vigencia, permiso por colección). **No consulta la BD.**
- El frontend es una SPA estática **en el mismo proyecto de Vercel que la API** (D-13, 2026-10-18): la SPA en `/` y la API en `/api/*`, con un solo origen. Queda fuera del lab.
- Costo cero **sin tarjeta ni exposición a cobros** que el museo tenga que gestionar (por eso se descartó Cloud Run, D-10). Cada cifra de capa gratuita se cita con la **URL oficial y la fecha de consulta**. Los agregadores no valen.

## Requisitos que mandan

| ID | Exigencia | Medición |
|---|---|---|
| RNF-04 | Búsqueda por código exacto en **< 3 s (ERS v2) o < 5 s (catálogo)**, sin cerrar (D-08), con ≥ 10 000 piezas; listados paginados | De punta a punta desde Lima, en frío y en caliente; se reporta contra ambos umbrales |
| RNF-05 | 20 000 piezas y 10 usuarios sin degradar RNF-04 | 10 clientes buscando **mientras corre una importación** |
| RNF-19 | Una operación interrumpida no deja datos a medias | Matar la instancia a mitad del lote y verificar que se reanuda o revierte |
| RNF-13 | Nube sin pagos obligatorios | Proyectar el consumo mensual contra cada capa gratuita |
| RNF-18 | Ley 29733 | Excel con datos reales: ver las reglas de datos |
| RNF-08 / RF-57 | Autorización y visibilidad de campos en el servidor | La búsqueda semántica no filtra campos ocultos ni colecciones sin permiso |
| RF-28 | Importar .xlsx y .xls | Probar ambos formatos |
| RIA-02 | Embedding de la consulta en runtime | La latencia del proveedor suma al tiempo de búsqueda (ojo: en la matriz ISO, RIA-02 es otra cosa; la búsqueda semántica está "Fuera del núcleo") |
| RNF-14 | Respaldo periódico y **restauración probada** (exigible) | E6: pg_dump → B2 programado y restauración completa medida |
| RF-42/43 | Búsqueda por atributos con tesauro jerárquico y filtros combinados | E8: CTE recursiva + FTS + paginación bajo carga |
| RF-48/49 | Exportar a Excel y PDF respetando la visibilidad | E8: RSS pico con 20 000 piezas en 512 MB |
| RF-10, RNF-12 | Varias fotos por pieza en almacenamiento de objetos | E9: subida prefirmada vs por Worker, miniaturas, cuota de B2 (10 GB para fotos, miniaturas y dumps; P-06, P-07) |

## Reglas de trabajo

- **Una sola app Node**: con Dockerfile en Render y exportada como función en Vercel (`api/src/vercel.ts`, Build Output API). Todo lo que varía va por variables de entorno.
- `GET /health` **no toca la BD**.
- La importación escribe **por lotes o con `COPY`, nunca fila por fila**. Las columnas sin destino van a JSONB.
- Runtime, Neon y B2 co-ubicados en el este de EE. UU. (D-06), con compresión activa. El keep-alive (solo Render) pega a `/health` y **nunca despierta a Neon**.
- **Decisiones por descarte**: si un filtro duro (costo cero sin tarjeta, requisito exigible, RNF-18) deja una sola opción, el agente la cierra en `DECISIONS.md` con la evidencia y la condición medible que la reabriría, y el arquitecto da el visto bueno. **El arquitecto decide** cuando hay empate real, cuando se reabre una decisión cerrada y en todo lo que involucre personas o la institución (preguntas P-xx en `DECISIONS.md`). Las decisiones de implementación del lab las toma el agente y deja una línea en `DECISIONS.md`.
- **Pasos humanos** en `HUMAN_STEPS.md`: ordenados, con la ruta de consola, el valor a devolver y cómo verificar. Si un paso humano bloquea, se avisa y se sigue con lo que no dependa de él.
- **Resultados** en `results/RESULTS.md` (una tabla por experimento y una matriz final), con los datos crudos en `results/raw/*.csv`. Cada número lleva fecha, región, configuración y comando.
- Las cuentas del lab son del arquitecto. Las de producción serán **institucionales del museo** y se configuran en vivo con ellos (P-01): todo paso de `infra/` debe poder repetirse desde cero.
- Las latencias y cargas de punta a punta se corren **desde la máquina del arquitecto en Lima** (San Isidro, AS265691).
- **Pasos humanos mínimos**: lo que el agente puede hacer por CLI sin mostrar secretos (por ejemplo, `gh secret set` desde `.env`) no se le pide al arquitecto.
- El keep-alive por cron y las prácticas "toleradas" se documentan como **riesgo**, nunca como garantía.
- Alcance mínimo: no se diseña el producto ni se elige ORM de producción. El esquema se limita a pieza, identificador, colección, lote y origen en JSONB, más lo que pidan BetterAuth y la búsqueda semántica.
- Al cerrar un experimento se actualiza `RESULTS.md` y se resume en 3 a 5 líneas qué cambió en la decisión.

## Reglas de datos (RNF-18, Ley 29733)

- El Excel real vive **solo** en `data/private/`, que está en `.gitignore` igual que `*.xlsx`, `*.xls` y `.env*`. **Nunca se commitea.**
- **El propio agente es un proveedor externo**: lo que imprime en consola sale de la máquina. Para inspeccionar el Excel se usa `tools/profile-excel`, que solo muestra encabezados, tipos inferidos, tasa de llenado, cardinalidad y **máscaras de formato** (`AAA-9999`). Nunca muestra valores de texto libre ni nombres.
- **Nada real sale de la máquina** (D-01 replanteada, 2026-10-08). Todo lo que va a la nube (BD, runtimes, embeddings, servicio vectorial) sale de `tools/synth`: datos 100 % sintéticos generados a partir de las estadísticas del perfil. La fidelidad se mide con `tools/compare-profile`.
- El perfil público (`tools/fixtures/*.profile.json`, sin máscaras de columnas sensibles ni conteos de señales) sí se commitea.
- Las fotos de H7 son la única excepción posible: van a B2 privado y solo con la aprobación del arquitecto. Por defecto, `--synthetic`.
- El texto que se embebe usa solo campos descriptivos visibles para el rol de consulta (`EMBED_FIELDS` en `api/src/import/mapping.ts`).
- Secretos: solo en `.env` (nube), `.env.local` (local) o el gestor del proveedor. `.env.example` lleva las claves vacías. **No se imprime `.env`**: `tools/src/env-init.ts` y `infra/runtime-env.mjs` lo leen sin mostrar valores.

## Mapa del repo

```
AGENTS.md / CLAUDE.md   contexto persistente
PLAN.md                 plan por experimento: comandos, criterios, orden y reglas de medición
HUMAN_STEPS.md          checklist del arquitecto
DECISIONS.md            decisiones abiertas (arquitecto), cerradas, hallazgos para el producto y decisiones del agente
docker-compose.yml      Postgres 17 + pgvector local (5433) y BD de restauración en Postgres 18, como Neon (5434, perfil "restore")
api/                    app Node única + Dockerfile (E1, E2, E3, E8, E9) · migrations/ en SQL plano
worker/                 Cloudflare Worker de medios (E4, E9) + Cron Trigger de keep-alive de Render
tools/                  perfilado, comparación de perfiles, generación sintética, env-init · fixtures/ perfil público
bench/                  mediciones desde Lima (preflight, latency, load, cold, import, resilience, db, egress,
                        storage, export, media, neon-usage, cloudrun-usage, report) · lib/ común
infra/                  render/, cloudflare/ (incluye el keep-alive), backup/ (E6) · gcp/ y billing-killswitch/ sin uso (D-10)
internals/              ERS y catálogo de requisitos (ignorado por git)
results/RESULTS.md      tablas y matriz final; results/raw/*.csv datos crudos; results/raw/runs/*.json contexto
data/private/           Excel, perfil y fotos reales (ignorado por git)
data/synth/             datasets sintéticos generados (ignorado por git; se regeneran con tools/synth)
docs/architecture/      informe técnico final del lab (arquitectura, infraestructura y stack) + anexos de evidencia, alternativas y cuotas
                        runbook.md (borrador de operación) · c4/ modelo LikeC4 (guía en c4/AGENTS.md; `npm run c4`)
```
