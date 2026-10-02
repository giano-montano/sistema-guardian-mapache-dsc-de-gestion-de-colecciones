# AGENTS.md: laboratorio POC de arquitectura (rama `lab`)

Contexto persistente para cualquier agente o persona que trabaje en este repo. Si algo aquí contradice una instrucción nueva del arquitecto, prevalece la instrucción nueva y se actualiza este archivo.

## Qué es este repo

Es un laboratorio de **pruebas de concepto** del Grupo 11 (curso 1INF47, PUCP, 2026-2) para el *Sistema de Gestión y Digitalización de Colecciones Museográficas* del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga". **No es el producto.** Su único fin es producir **números medidos, fechados y reproducibles** para el *Documento de Alternativas de la Solución*.

Datos del museo: sin personal de TI, 3 a 7 usuarios reales (se prueba con 10 concurrentes), unas 4 000 piezas hoy y un techo de diseño de 20 000.

## Preguntas que el lab responde

1. Runtime de la API: **Cloud Run (free tier) vs Render (Free)**.
2. PostgreSQL: **Neon vs una alternativa** con un comportamiento opuesto en algo que importe (como máximo una).
3. Vectorial: **pgvector vs un servicio vectorial aparte**.
4. Verificar dos piezas ya decididas: el **Worker de medios (D2)** y el **patrón de segundo plano**.

## Decisiones cerradas (no se reabren; la evidencia en contra se reporta y se sigue)

- TypeScript sobre Node.js. Autenticación con BetterAuth, con su hash por defecto.
- PostgreSQL. Todo proveedor debe tener **JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish`, CTE recursivas y transacciones**. Este es un filtro excluyente. pgvector no es filtro, solo desempate.
- El LLM es Groq y no se compara.
- Los embeddings vienen de un proveedor externo gratuito, nunca de un modelo dentro de la API.
- Los objetos van en R2 (compatible con S3). La BD guarda solo referencias. Las imágenes **nunca** son públicas (RF-50).
- D2: un Cloudflare Worker hace de proxy a R2 y valida un token HMAC/JWT emitido por la API (pieza, vigencia, permiso por colección). **No consulta la BD.**
- El frontend estático en Cloudflare queda fuera del lab.
- Costo cero. Cada cifra de capa gratuita se cita con la **URL oficial y la fecha de consulta**. Los agregadores no valen.

## Requisitos que mandan

| ID | Exigencia | Medición |
|---|---|---|
| RNF-04 | Búsqueda por código exacto en < 5 s con ≥ 10 000 piezas; listados paginados | De punta a punta desde Lima, en frío y en caliente |
| RNF-05 | 20 000 piezas y 10 usuarios sin degradar RNF-04 | 10 clientes buscando **mientras corre una importación** |
| RNF-19 | Una operación interrumpida no deja datos a medias | Matar la instancia a mitad del lote y verificar que se reanuda o revierte |
| RNF-13 | Nube sin pagos obligatorios | Proyectar el consumo mensual contra cada capa gratuita |
| RNF-18 | Ley 29733 | Excel con datos reales: ver las reglas de datos |
| RNF-08 / RF-57 | Autorización y visibilidad de campos en el servidor | La búsqueda semántica no filtra campos ocultos ni colecciones sin permiso |
| RF-28 | Importar .xlsx y .xls | Probar ambos formatos |
| RIA-02 | Embedding de la consulta en runtime | La latencia del proveedor suma al tiempo de búsqueda |

## Reglas de trabajo

- **Una sola app Node y un solo Dockerfile**, desplegados igual en Cloud Run y en Render. Todo lo que varía va por variables de entorno.
- `GET /health` **no toca la BD**.
- La importación escribe **por lotes o con `COPY`, nunca fila por fila**. Las columnas sin destino van a JSONB.
- Cloud Run: `min-instances=0`, `max-instances` de 1 a 2, región co-ubicada con la BD y compresión activa.
- **Decisiones del arquitecto** (en `DECISIONS.md` con 2 o 3 opciones, tradeoffs y evidencia; **el agente no elige**): proveedor de embeddings, BD alternativa, servicio vectorial, columnas a excluir y patrón de segundo plano en Cloud Run. Las decisiones de implementación del lab las toma el agente y deja una línea en `DECISIONS.md`.
- **Pasos humanos** en `HUMAN_STEPS.md`: ordenados, con la ruta de consola, el valor a devolver y cómo verificar. Si un paso humano bloquea, se avisa y se sigue con lo que no dependa de él.
- **Resultados** en `results/RESULTS.md` (una tabla por experimento y una matriz final), con los datos crudos en `results/raw/*.csv`. Cada número lleva fecha, región, configuración y comando.
- Las latencias y cargas de punta a punta se corren **desde la máquina del arquitecto en Lima** (San Isidro, AS265691).
- El keep-alive por cron y las prácticas "toleradas" se documentan como **riesgo**, nunca como garantía.
- Alcance mínimo: no se diseña el producto ni se elige ORM de producción. El esquema se limita a pieza, identificador, colección, lote y origen en JSONB, más lo que pidan BetterAuth y la búsqueda semántica.
- Al cerrar un experimento se actualiza `RESULTS.md` y se resume en 3 a 5 líneas qué cambió en la decisión.

## Reglas de datos (RNF-18, Ley 29733)

- El Excel real vive **solo** en `data/private/`, que está en `.gitignore` igual que `*.xlsx`, `*.xls` y `.env`. **Nunca se commitea.**
- **El propio agente es un proveedor externo**: lo que imprime en consola sale de la máquina. Para inspeccionar el Excel se usa `tools/profile-excel`, que solo muestra encabezados, tipos inferidos, tasa de llenado, cardinalidad y **máscaras de formato** (`AAA-9999`). Nunca muestra valores de texto libre ni nombres.
- No se envía nada a embeddings, Groq ni otro proveedor hasta que el arquitecto apruebe la lista de columnas a excluir o anonimizar.
- El dataset sintético de 20 000 piezas se genera a partir de los datos **ya anonimizados**.
- El texto que se embebe usa solo campos descriptivos visibles para el rol de consulta. Quedan fuera los donantes, las condiciones de comodato y la valorización.
- Secretos: solo en `.env` (local) o en el gestor del proveedor. `.env.example` lleva las claves vacías. **No se imprime `.env`.**

## Mapa del repo

```
AGENTS.md / CLAUDE.md   contexto persistente
PLAN.md                 plan por experimento, orden y dependencias
HUMAN_STEPS.md          checklist del arquitecto
DECISIONS.md            decisiones abiertas (arquitecto) y de implementación (agente)
api/                    app Node única + Dockerfile (E1, E2, E3)
worker/                 Cloudflare Worker de medios (E4)
tools/                  perfilado, anonimización y generación sintética del Excel
bench/                  scripts de medición desde Lima
infra/                  scripts gcloud/Render/Cloudflare, función de corte de billing (E5)
results/RESULTS.md      tablas y matriz final; results/raw/*.csv con datos crudos
data/private/           Excel y fotos reales (ignorado por git)
```
