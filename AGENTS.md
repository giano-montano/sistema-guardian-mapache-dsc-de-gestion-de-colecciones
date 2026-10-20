# AGENTS.md: diseño del producto (rama `dev`)

Contexto persistente para cualquier agente o persona que trabaje en esta rama. Si algo aquí contradice una instrucción nueva del arquitecto, prevalece la instrucción nueva y se actualiza este archivo.

## Qué es

Es el *Sistema de Gestión y Digitalización de Colecciones Museográficas* del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga". Lo hace el Grupo 11 (curso 1INF47, PUCP, 2026-2).

- El museo no tiene personal de TI.
- Tiene de 3 a 7 usuarios reales; el diseño apunta a 10 concurrentes.
- Guarda unas 4 000 piezas hoy, con un techo de diseño de 20 000.

**Fase actual:** construcción. El diseño (C4 hasta componentes, despliegue y decisiones) está cerrado, y desde el 2026-10-20 hay un **prototipo base**: dos funcionalidades de ejemplo completas (autenticación con usuarios, y piezas con consulta), el CI/CD y las guías para los devs. El resto lo construye el equipo siguiendo ese ejemplo (`docs/desarrollo/componentes.md`).

**Hay dos arquitecturas con el mismo diseño lógico** (D-18):
- la **gratuita**, candidata a producción para el museo, diseñada para vivir a costo cero. Su adopción depende de un piloto que el museo acepte conociendo sus riesgos (G-01);
- la **AWS académica** (`aws-academico`), que es el prototipo del curso en AWS Academy Learner Lab. Existe para cumplir el fin académico del curso y no tiene que durar.

Lo lógico es común a las dos: el contexto, los componentes, los flujos y el stack. Solo cambia la plataforma. Cada una tiene su propio modelo C4, y un solo código corre en ambas (D-24).

## Ramas

El flujo es `feature/*` → PR hacia `dev` → PR de release de `dev` hacia `main`, que despliega (A-07, `CONTRIBUTING.md`).

| Rama | Para qué |
|---|---|
| `feature/*` | Una por cambio. Salen de `dev` y vuelven a `dev` por PR, con el CI en verde |
| `dev` | Integración: el producto (código y diseño) listo para desplegar |
| `main` | Rama por defecto: **lo desplegado** en la AWS académica. Cada push despliega (A-08). **Solo el arquitecto hace merge hacia `main`** |
| `lab` | Laboratorio de pruebas de concepto. **Cerrado** el 2026-10-19 en `3fa1058`. Ahí están las mediciones, los scripts de `infra/` y las decisiones D-01 a D-14 |
| `lab-aws-academico` | Sale de `lab@3fa1058`. Es el banco de pruebas de la AWS académica: la entrada de Lambda, Terraform y las mediciones (`results/RESULTS-aws-academico.md`). El producto reusó de ahí la entrada de Lambda, la firma S3 y el Terraform |

## Dónde está cada cosa

```
api/                       la API (Hono, Node 22): un componente por carpeta en src/ (D-16), migraciones SQL en
                           migrations/, pruebas junto al código y en test/. Entradas: lambda.ts, vercel.ts, node.ts (D-24)
web/                       la SPA (React, Vite, React Router, TanStack Query, shadcn/ui; D-15, D-28)
esquemas/                  esquemas de zod compartidos por la API y la SPA (D-28)
infra/aws-academico/       Terraform y scripts: levantar.sh, desplegar.sh (lo que corre el CD), cargar-credenciales.sh
.github/workflows/         ci.yml (cada PR) y cd.yml (cada push a main)
DEPLOYMENT.md              el CI/CD, cómo despliega el arquitecto, qué hacer si falla, levantar y bajar el entorno
CONTRIBUTING.md            ramas, PR, herramientas de calidad (ESLint, Prettier, Vitest) y reglas del equipo
docs/desarrollo/           guías para los devs: local, componentes e implementación
docs/architecture/
  AGENTS.md                guía de los dos modelos LikeC4: estructura, vocabulario, convenciones, comandos
  decisiones.md            decisiones generales, que valen para las dos (D-xx), y la tabla
                           de IDs renumerados el 2026-10-20
  gratuita/                arquitectura candidata a producción (G-01)
    decisiones.md            decisiones propias de la gratuita (G-xx) e índice de las del lab que le tocan
    c4/                      modelo LikeC4 "gratuita"
    informe-laboratorio.md   por qué el stack y la infraestructura son los que son (lab congelado)
    anexos/                  A: evidencia medida · B: alternativas descartadas · C: cuotas gratuitas
    runbook.md               operación y aprovisionamiento (borrador; se completa con el museo)
    transicion-desde-aws.md  qué cambiar para llevar el código de la AWS académica a la gratuita,
                             o para probar la gratuita en una rama
    evaluacion-viabilidad.md viabilidad, riesgos, costos operativos y condiciones de adopción
  aws-academico/           arquitectura del prototipo del curso
    decisiones.md            decisiones propias de la AWS académica (A-xx)
    c4/                      modelo LikeC4 "aws-academico"
    plataforma.md            Learner Lab verificado, mapeo, límites, evidencia medida, restricciones
                             al código, costos y cómo condiciona el CI/CD
internals/                 fuera de git: la ERS, el catálogo de requisitos e insumos para los
                           documentos del curso que no viven en el repo
```

**En el repo vive solo lo que importa para construir el sistema:** el C4, el despliegue, las decisiones y el runbook. Los demás entregables del curso (clases con diccionario, estados, colaboración, BD) los arma el arquitecto. Sus insumos van en `internals/insumos-para-entregables-curso/` y no se commitean.

## Decisiones cerradas (no se reabren sin el arquitecto)

**Comunes a las dos arquitecturas:**

| Pieza | Decisión |
|---|---|
| Lenguaje y API | TypeScript sobre Node.js 22, con Hono. **Un solo código con una entrada por plataforma** (D-24) |
| Autenticación | BetterAuth, con su hash por defecto |
| Frontend | SPA de React con Vite (D-15), **en el mismo origen que la API**: la SPA en `/` y la API en `/api/*` (D-13) |
| Componentes | 12 componentes de la API por responsabilidad (D-16). Auditoría escrita por cada componente en su transacción (D-17) |
| Base de datos | PostgreSQL 18 con pgvector. La BD guarda solo referencias a los objetos |
| Objetos | Buckets privados con API S3. Las imágenes nunca son públicas (RF-50). Subida con URL prefirmada que firma el tipo y el tamaño |
| Embeddings y LLM | Cloudflare Workers AI y Groq (D-02, A-06) |
| Stack de la SPA y contrato | React Router, TanStack Query, react-hook-form, shadcn/ui con Tailwind. Esquemas de zod compartidos (`esquemas/`), `@hono/zod-openapi` en la API (`/api/openapi.json`) y `hono/client` tipado en la SPA (D-28) |
| Código y calidad | Monorepo con pnpm (por la cadena de suministro), TypeScript 6.0, ESLint con typescript-eslint, Prettier y Vitest contra un Postgres real. La API para Lambda se empaqueta con esbuild (D-29) |

**Lo que cambia por plataforma:**

| Pieza | Gratuita (candidata a producción) | AWS académica (prototipo) |
|---|---|---|
| Runtime | **Vercel Hobby**, `iad1`, Fluid compute (D-11). Plan B: Render Free | **Lambda con Function URL** y streaming, que sirve la SPA y la API (A-01) |
| Base de datos | **Neon Free**, `aws-us-east-1` (D-03) | **RDS for PostgreSQL 18**, `db.t4g.small`, pública con TLS (A-02) |
| Objetos | **Backblaze B2**, US East (D-12) | **S3**, `us-east-1` (A-03) |
| Lectura de fotos | **Worker de Cloudflare** que valida un token de la API y **no consulta la BD** | **URL prefirmada de corta vida** emitida por la API; no hay Worker (A-03) |
| Respaldo | `pg_dump` diario por GitHub Actions hacia B2, más el versionado de B2 (D-14) | Backups automáticos de RDS, más el versionado de S3 (A-04) |
| Infraestructura | Scripts por proveedor | Terraform (A-05) |
| Despliegue | Todavía no hay: se arma al llevar el código a la gratuita (`transicion-desde-aws.md`) | **Entrega continua:** CI en cada PR; CD en cada push a `main`, con las credenciales del lab que carga el arquitecto (A-07). Despliega código, infraestructura y migraciones (A-08) con recursos `matp-*` (A-09) |
| Costo | Cero, **sin tarjeta** ni exposición a cobros que el museo tenga que gestionar | El crédito del Learner Lab, compartido con INF384 |

Las restricciones que la gratuita le impone al código están en la tabla 6.4 del informe, y valen también para AWS, porque el código es uno solo. Las de AWS están en la sección 5 de `aws-academico/plataforma.md`. **El resumen práctico para escribir código está en `docs/desarrollo/guia-implementacion.md`:** léelo antes de tocar la API.

## Reglas

- **El arquitecto decide** cuando hay un empate real, cuando se reabre una decisión cerrada y en todo lo que involucre personas o la institución.
- **Las decisiones nuevas** van con su condición de reapertura en uno de tres archivos: `docs/architecture/decisiones.md` si valen para las dos arquitecturas (D-xx), `gratuita/decisiones.md` si son solo de la gratuita (G-xx) o `aws-academico/decisiones.md` si son solo de la AWS académica (A-xx). Cada archivo lleva su contador de «la próxima es».
- **El modelo C4 dibuja decisiones; no las toma.** Si contradice una decisión, se corrige el modelo.
- **Datos (RNF-18, Ley 29733):** el Excel real y las fotos del museo nunca se commitean ni se muestran a un agente, porque el agente es un proveedor externo y lo que imprime sale de la máquina. Para describir los datos se usa el perfil público del lab (`tools/fixtures/` en `lab`).
- **Secretos:** solo en `.env` o en el gestor de cada proveedor (en AWS, SSM Parameter Store). Nunca se imprimen ni se pegan en el chat. Las credenciales del Learner Lab también son secretos: viven en `~/.aws/credentials` y cambian en cada sesión.
- **Learner Lab:** la cuenta tiene recursos del curso INF384, que **no se tocan**. Los de este proyecto llevan el prefijo `matp-`. Crear o borrar recursos se consulta.
- **Código:** sigue el ejemplo de `api/src/piezas/` y `CONTRIBUTING.md`. Antes de subir, `pnpm verificar` (lint, formato, tipos y pruebas) tiene que pasar. Toda escritura se audita en su transacción y su prueba lo verifica (D-17). Lo que es de implementación (reintentos, retomas, limpieza) va en `docs/desarrollo/guia-implementacion.md`, no en las decisiones.
- **Commit y push de `dev` están autorizados.** El merge o el push a `main` despliega: lo hace solo el arquitecto. Cualquier otra acción hacia afuera se consulta.
