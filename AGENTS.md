# AGENTS.md: diseño del producto (rama `dev`)

Contexto persistente para cualquier agente o persona que trabaje en esta rama. Si algo aquí contradice una instrucción nueva del arquitecto, prevalece la instrucción nueva y se actualiza este archivo.

## Qué es

Es el *Sistema de Gestión y Digitalización de Colecciones Museográficas* del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga". Lo hace el Grupo 11 (curso 1INF47, PUCP, 2026-2).

- El museo no tiene personal de TI.
- Tiene de 3 a 7 usuarios reales; el diseño apunta a 10 concurrentes.
- Guarda unas 4 000 piezas hoy, con un techo de diseño de 20 000.

**Fase actual:** arquitectura y diseño. Se trabaja el modelo C4 hasta componentes, el despliegue y, solo si hace falta, algún diagrama de secuencia. Todavía no hay código del producto.

**Hay dos arquitecturas con el mismo diseño lógico** (D-18):
- la **gratuita**, candidata a producción para el museo, diseñada para vivir a costo cero. Su adopción depende de un piloto que el museo acepte conociendo sus riesgos (G-01);
- la **AWS académica** (`aws-academico`), que es el prototipo del curso en AWS Academy Learner Lab. Existe para cumplir el fin académico del curso y no tiene que durar.

Lo lógico es común a las dos: el contexto, los componentes, los flujos y el stack. Solo cambia la plataforma. Cada una tiene su propio modelo C4, y un solo código corre en ambas (D-24).

## Ramas

| Rama | Para qué |
|---|---|
| `dev` | El producto: diseño ahora, código después |
| `lab` | Laboratorio de pruebas de concepto. **Cerrado** el 2026-10-19 en `3fa1058`. Ahí están las mediciones, los scripts de `infra/` y las decisiones D-01 a D-14 |
| `lab-aws-academico` | Sale de `lab@3fa1058`. Es el banco de pruebas de la AWS académica: la entrada de Lambda, Terraform (`infra/aws-academico/`) y las mediciones (`results/RESULTS-aws-academico.md`) |
| `main` | Rama por defecto. Tiene el workflow de respaldo del lab, desactivado |

## Dónde está cada cosa

```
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

**Lo que cambia por plataforma:**

| Pieza | Gratuita (candidata a producción) | AWS académica (prototipo) |
|---|---|---|
| Runtime | **Vercel Hobby**, `iad1`, Fluid compute (D-11). Plan B: Render Free | **Lambda con Function URL** y streaming, que sirve la SPA y la API (A-01) |
| Base de datos | **Neon Free**, `aws-us-east-1` (D-03) | **RDS for PostgreSQL 18**, `db.t4g.small`, pública con TLS (A-02) |
| Objetos | **Backblaze B2**, US East (D-12) | **S3**, `us-east-1` (A-03) |
| Lectura de fotos | **Worker de Cloudflare** que valida un token de la API y **no consulta la BD** | **URL prefirmada de corta vida** emitida por la API; no hay Worker (A-03) |
| Respaldo | `pg_dump` diario por GitHub Actions hacia B2, más el versionado de B2 (D-14) | Backups automáticos de RDS, más el versionado de S3 (A-04) |
| Infraestructura | Scripts por proveedor | Terraform (A-05) |
| Costo | Cero, **sin tarjeta** ni exposición a cobros que el museo tenga que gestionar | El crédito del Learner Lab, compartido con INF384 |

Las restricciones que la gratuita le impone al código están en la tabla 6.4 del informe, y valen también para AWS, porque el código es uno solo. Las de AWS están en la sección 5 de `aws-academico/plataforma.md`. Léelas antes de diseñar componentes.

## Reglas

- **El arquitecto decide** cuando hay un empate real, cuando se reabre una decisión cerrada y en todo lo que involucre personas o la institución.
- **Las decisiones nuevas** van con su condición de reapertura en uno de tres archivos: `docs/architecture/decisiones.md` si valen para las dos arquitecturas (D-xx), `gratuita/decisiones.md` si son solo de la gratuita (G-xx) o `aws-academico/decisiones.md` si son solo de la AWS académica (A-xx). Cada archivo lleva su contador de «la próxima es».
- **El modelo C4 dibuja decisiones; no las toma.** Si contradice una decisión, se corrige el modelo.
- **Datos (RNF-18, Ley 29733):** el Excel real y las fotos del museo nunca se commitean ni se muestran a un agente, porque el agente es un proveedor externo y lo que imprime sale de la máquina. Para describir los datos se usa el perfil público del lab (`tools/fixtures/` en `lab`).
- **Secretos:** solo en `.env` o en el gestor de cada proveedor (en AWS, SSM Parameter Store). Nunca se imprimen ni se pegan en el chat. Las credenciales del Learner Lab también son secretos: viven en `~/.aws/credentials` y cambian en cada sesión.
- **Learner Lab:** la cuenta tiene recursos del curso INF384, que **no se tocan**. Los de este proyecto llevan el prefijo `matp-`. Crear o borrar recursos se consulta.
- **Commit y push de `dev` están autorizados.** Cualquier otra acción hacia afuera se consulta.
