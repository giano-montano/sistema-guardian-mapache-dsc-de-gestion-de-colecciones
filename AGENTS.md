# AGENTS.md: diseño del producto (rama `dev`)

Contexto persistente para cualquier agente o persona que trabaje en esta rama. Si algo aquí contradice una instrucción nueva del arquitecto, prevalece la instrucción nueva y se actualiza este archivo.

## Qué es

Es el *Sistema de Gestión y Digitalización de Colecciones Museográficas* del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga". Lo hace el Grupo 11 (curso 1INF47, PUCP, 2026-2).

- El museo no tiene personal de TI.
- Tiene de 3 a 7 usuarios reales; el diseño apunta a 10 concurrentes.
- Guarda unas 4 000 piezas hoy, con un techo de diseño de 20 000.

**Fase actual:** arquitectura y diseño. Se trabaja el modelo C4 hasta componentes, el despliegue y, solo si hace falta, algún diagrama de secuencia. Todavía no hay código del producto.

## Ramas

| Rama | Para qué |
|---|---|
| `dev` | El producto: diseño ahora, código después |
| `lab` | Laboratorio de pruebas de concepto. **Cerrado** el 2026-10-19 en `3fa1058`. Ahí están las mediciones, los scripts de `infra/` y las decisiones D-01 a D-14 |
| `main` | Rama por defecto. Tiene el workflow de respaldo del lab, desactivado |

## Dónde está cada cosa

```
docs/architecture/
  informe-laboratorio.md   por qué el stack y la infraestructura son los que son (lab)
  anexos/                  A: evidencia medida · B: alternativas descartadas · C: cuotas gratuitas
  decisiones.md            decisiones nuevas del producto (D-15 en adelante)
  runbook.md               operación y aprovisionamiento (borrador; se completa con el museo)
  c4/                      modelo LikeC4: contexto, contenedores, componentes, despliegue y flujos
                           (guía en c4/AGENTS.md)
internals/                 fuera de git: la ERS, el catálogo de requisitos e insumos para los
                           documentos del curso que no viven en el repo
```

**En el repo vive solo lo que importa para construir el sistema:** el C4, el despliegue, las decisiones y el runbook. Los demás entregables del curso (clases con diccionario, estados, colaboración, BD) los arma el arquitecto. Sus insumos van en `internals/insumos-para-entregables-curso/` y no se commitean.

## Decisiones cerradas (no se reabren sin el arquitecto)

| Pieza | Decisión |
|---|---|
| Lenguaje y API | TypeScript sobre Node.js, con Hono |
| Autenticación | BetterAuth, con su hash por defecto |
| Runtime | **Vercel Hobby**, región `iad1`, Fluid compute (D-11). El plan B es Render Free, con el mismo código |
| Frontend | SPA estática **en el mismo proyecto y origen que la API**: la SPA en `/` y la API en `/api/*` (D-13) |
| Base de datos | **Neon Free**, PostgreSQL 18 con pgvector, en `aws-us-east-1` |
| Objetos | **Backblaze B2**, US East, con buckets privados (D-12). La BD guarda solo referencias. Las imágenes nunca son públicas (RF-50) |
| Fotos | Las sirve un **Worker de Cloudflare** que valida un token HMAC emitido por la API. **No consulta la BD** |
| Embeddings | Cloudflare Workers AI |
| LLM | Groq |
| Respaldo | De la BD, `pg_dump` diario por GitHub Actions hacia B2. De las fotos, el versionado de B2 (D-14) |
| Costo | Cero, **sin tarjeta** ni exposición a cobros que el museo tenga que gestionar |

Las restricciones que esto le impone al código están en la tabla 6.4 del informe. Las consideraciones para la implementación, en la 6.5. Léelas antes de diseñar componentes.

## Reglas

- **El arquitecto decide** cuando hay un empate real, cuando se reabre una decisión cerrada y en todo lo que involucre personas o la institución.
- **Las decisiones nuevas** van en `docs/architecture/decisiones.md`, con su condición de reapertura.
- **El modelo C4 dibuja decisiones; no las toma.** Si contradice una decisión, se corrige el modelo.
- **Datos (RNF-18, Ley 29733):** el Excel real y las fotos del museo nunca se commitean ni se muestran a un agente, porque el agente es un proveedor externo y lo que imprime sale de la máquina. Para describir los datos se usa el perfil público del lab (`tools/fixtures/` en `lab`).
- **Secretos:** solo en `.env` o en el gestor de cada proveedor. Nunca se imprimen ni se pegan en el chat.
- **Commit y push de `dev` están autorizados.** Cualquier otra acción hacia afuera se consulta.
