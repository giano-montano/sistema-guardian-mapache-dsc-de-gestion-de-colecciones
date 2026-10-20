# Decisiones generales de arquitectura

Registro de las decisiones del producto que valen **para las dos arquitecturas**, desde el 2026-10-19.

Hay dos arquitecturas con un mismo diseño lógico (D-18), y cada una tiene sus propias decisiones de plataforma:

| Archivo | Qué guarda | Prefijo | La próxima es |
|---|---|---|---|
| Este | Lo que vale para las dos: lo lógico, el stack, el código y cómo se organizan las dos arquitecturas | `D-` | **D-30** |
| [`gratuita/decisiones.md`](gratuita/decisiones.md) | Lo propio de la gratuita, candidata a producción en el museo (G-01) | `G-` | **G-02** |
| [`aws-academico/decisiones.md`](aws-academico/decisiones.md) | Lo propio de la AWS académica, el prototipo del curso en el Learner Lab | `A-` | **A-10** |

**Dónde va una decisión nueva.** Si cambia lo lógico (contexto, componentes, flujos, stack, código) o vale igual en las dos, va aquí. Si solo toca la plataforma de una, va en el archivo de esa arquitectura. Cuando una decisión general se aplica distinto en cada plataforma, lo dice dentro de la misma decisión, con viñetas «En la gratuita» y «En la AWS académica». Una decisión de plataforma puede citar a la otra arquitectura para explicar por qué difiere, pero no decide nada sobre ella.

## IDs renumerados el 2026-10-20

Hasta el 2026-10-20 había un solo archivo con una sola secuencia (D-15 a D-26). Al separar los archivos, las decisiones de plataforma tomaron el prefijo de su arquitectura. Los handoffs, el historial de git y el documento del curso pueden usar todavía los IDs anteriores:

| Antes | Ahora | Tema |
|---|---|---|
| D-19 | [A-01](aws-academico/decisiones.md#a-01-runtime-lambda-con-function-url-cerrada-2026-10-19) | Runtime: Lambda con Function URL |
| D-20 | [A-02](aws-academico/decisiones.md#a-02-base-de-datos-rds-for-postgresql-pública-con-tls-cerrada-2026-10-19) | Base de datos: RDS pública con TLS |
| D-21 | [A-03](aws-academico/decisiones.md#a-03-objetos-s3-privado-y-fotos-por-url-prefirmada-cerrada-2026-10-19) | Objetos: S3 y fotos por URL prefirmada |
| D-22 | [A-04](aws-academico/decisiones.md#a-04-respaldo-backups-de-rds-y-versionado-de-s3-cerrada-2026-10-19) | Respaldo: backups de RDS y versionado de S3 |
| D-23 | [A-05](aws-academico/decisiones.md#a-05-infraestructura-como-código-terraform-cerrada-2026-10-19) | Infraestructura como código: Terraform |
| D-25 | [A-06](aws-academico/decisiones.md#a-06-ia-los-mismos-proveedores-externos-cerrada-2026-10-19) | IA: los mismos proveedores externos |
| D-26 | [G-01](gratuita/decisiones.md#g-01-la-gratuita-es-candidata-a-producción-sujeta-a-un-piloto-cerrada-2026-10-20) | La gratuita es candidata a producción |

D-15, D-16, D-17, D-18 y D-24 conservan su ID. D-19 a D-23, D-25 y D-26 quedan retiradas y no se reusan.

## Decisiones del laboratorio que valen para las dos

Las decisiones del laboratorio (D-01 a D-14 y P-01 a P-07) están cerradas y congeladas en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md). Su resumen está en la sección 6 de [`gratuita/informe-laboratorio.md`](gratuita/informe-laboratorio.md). Conservan su ID y no se reabren aquí. Si una decisión nueva obliga a reabrir alguna, se anota con la evidencia y la decide el arquitecto.

Las que valen para las dos arquitecturas son estas. Las propias de la gratuita están en [`gratuita/decisiones.md`](gratuita/decisiones.md).

| ID | Qué fija |
|---|---|
| D-01 | Los datos reales no salen de la máquina: la nube y los agentes trabajan con datos sintéticos (RNF-18) |
| D-02 | Embeddings con Cloudflare Workers AI (`@cf/baai/bge-m3`) |
| D-04 | Búsqueda vectorial con pgvector en la misma BD, sin un servicio aparte |
| D-08 | Umbral de RNF-04: 5 s. **Reemplazada por D-27** (3 s) |
| D-13 | La SPA y la API en el mismo origen (`/` y `/api/*`), con cookie de primera parte. **En la gratuita** eso es el mismo proyecto de Vercel; **en la AWS académica**, la misma Lambda (A-01) |
| «Stack propuesto», sin ID | Las miniaturas se generan en el navegador y se suben como un objeto más |
| P-04 | Respondía D-08 con 5 s. **Reemplazada por D-27** (3 s, como dice la ERS v2) |
| P-06, P-07 | Volumen de fotos: menos de 10 GB, ~3 GB hoy y ~1 GB más por año |

D-07, D-09 y D-10 son históricas: la cuenta de GCP, el alcance del lab y el descarte de Cloud Run ya no condicionan el producto.

## Índice

| ID | Tema | Estado |
|---|---|---|
| [D-15](#d-15-framework-de-la-spa-react-con-vite-cerrada-2026-10-19) | Framework de la SPA | Cerrada |
| [D-16](#d-16-componentes-de-la-api-por-responsabilidad-cerrada-2026-10-19) | Componentes de la API | Cerrada |
| [D-17](#d-17-auditoría-escrita-por-la-aplicación-cerrada-2026-10-19) | Auditoría de cambios | Cerrada |
| [D-18](#d-18-arquitectura-paralela-en-aws-para-el-prototipo-cerrada-2026-10-19) | Dos arquitecturas con el mismo diseño lógico | Cerrada |
| [D-24](#d-24-un-solo-código-con-una-entrada-por-plataforma-cerrada-2026-10-19) | Un código para las dos arquitecturas | Cerrada |
| [D-27](#d-27-umbral-de-rnf-04-3-s-cerrada-2026-10-20) | Umbral de RNF-04 | Cerrada |
| [D-28](#d-28-stack-de-la-spa-y-contrato-con-la-api-cerrada-2026-10-20) | Stack de la SPA y contrato con la API | Cerrada |
| [D-29](#d-29-estructura-del-código-y-herramientas-de-calidad-cerrada-2026-10-20) | Estructura del código y herramientas de calidad | Cerrada |

## Formato

Los tres archivos usan el mismo formato. Cada decisión lleva su propia sección:

```markdown
### D-xx: Título (estado, fecha)

- **Contexto:** qué la obliga y qué requisitos toca (RF/RNF).
- **Decisión:** lo elegido, en una o dos líneas.
- **Alternativas:** lo descartado y por qué.
- **Consecuencias:** qué cambia en el modelo C4 o en el código.
- **Se reabre si:** una condición medible.
```

El prefijo es el del archivo (`D-`, `G-` o `A-`). Estados: *propuesta*, *cerrada* (con el visto bueno del arquitecto), *reemplazada por X-yy*.

## Decisiones

### D-15: Framework de la SPA: React con Vite (cerrada, 2026-10-19)

- **Contexto:** D-13 fija que la SPA es estática y va en el mismo proyecto y origen que la API, sin un proceso propio. Faltaba elegir con qué se construye. Toca RNF-01, RNF-02 y RNF-03.
- **Decisión:** React con Vite y TypeScript, compilado a estáticos (`dist/`) que viajan en el mismo empaquetado de la API:
  - **en la gratuita**, se copian a `.vercel/output/static`;
  - **en la AWS académica**, van dentro del paquete de la Lambda (A-01).
- **Alternativas:** Next.js con `output: 'export'`. Se descarta por tres motivos:
  - el export estático exige conocer las rutas dinámicas al compilar (`generateStaticParams`), y la ficha de cada pieza (`/piezas/:id`, hasta 20 000 y cambiantes) no se puede pre-generar;
  - deshabilita lo que justifica usar Next: SSR, middleware, route handlers, la optimización de imágenes por defecto y las server actions;
  - la API ya usa un empaquetado propio, y el `dist/` de Vite se copia sin integración especial. **En la gratuita**, el empaquetado es la Build Output API, porque la detección de framework de Vercel no sirve con este repo (informe 5.1).
- **Consecuencias:** en el modelo C4, la SPA pasa a "React, Vite, TypeScript", con el código en `web/`. Todo el enrutamiento es del cliente, y las rutas que no son `/api/*` ni un archivo se reescriben a `index.html`:
  - **en la gratuita**, lo hace Vercel, y en el plan B (Render) Hono sirve la SPA con `serveStatic`;
  - **en la AWS académica**, lo hace la Lambda, que sirve los estáticos desde memoria (A-01).
- **Se reabre si:** hace falta renderizar en el servidor (por ejemplo, páginas públicas indexables), lo que contradiría D-13.

### D-16: Componentes de la API por responsabilidad (cerrada, 2026-10-19)

- **Contexto:** el nivel 3 del C4 divide la API en módulos. La ERS agrupa los RF en siete módulos (M1 a M7), pero varios mecanismos que impone la infraestructura los cortan: los tokens y las URL prefirmadas de medios (informe 5.5), la importación con lease y retoma (5.3), la exportación en streaming (5.4) y la IA desacoplada que pide RNF-16.
- **Decisión:** 12 componentes, cada uno una carpeta de `api/src/` con sus rutas, su lógica y su SQL:
  - `http`: monta las rutas, valida la sesión y arma la política del usuario;
  - `autenticacion`, `acceso`, `configuracion`, `vocabularios`, `piezas`, `adjuntos`, `importacion`, `consulta`, `reportes` y `auditoria`;
  - `ia`, `#fuera-del-nucleo`.

  Cada RF de la ERS está en un solo componente (metadato `requisitos` en `model/componentes-api.c4` de cada modelo C4). M3 (estado y ubicación) entra en `piezas`, porque son campos de la ficha con historial. `http` arma la política (acciones, colecciones y campos visibles) con `acceso`, y cada componente la aplica en su propio SQL (RNF-08).
- **Alternativas:** un componente por módulo de la ERS, más `http` y auditoría (9 componentes). Traza 1:1 con los CU, pero esconde en M1 y M5 los mecanismos que la infraestructura obliga a resolver aparte, y las vistas dinámicas quedarían apuntando a módulos grandes.
- **Consecuencias:** el nivel 3 tiene dos vistas, `componentes-api` (dependencias entre componentes) y `componentes-api-datos` (qué toca la BD, el bucket y la IA), porque juntas suman unas 40 flechas. El componente de IA consume el núcleo sin cambiar sus tablas ni sus reglas: guarda sus propios vectores y filtra con la consulta del núcleo.
- **Se reabre si:** un componente concentra tanto que hay que partirlo (por ejemplo, `piezas`, con 19 RF), o si dos componentes se acoplan tanto que conviene unirlos.

### D-17: Auditoría escrita por la aplicación (cerrada, 2026-10-19)

- **Contexto:** RNF-11 pide registrar, en cada operación crítica, usuario, fecha y hora, registro, operación, valor anterior y valor nuevo, sin que los usuarios funcionales puedan editarlo. RNF-10 pide que toda edición o carga sea trazable.
- **Decisión:** cada componente que escribe llama a `auditoria` dentro de su misma transacción, como en el lab. La importación agrupa sus registros por lote (`batch_id`).
- **Alternativas:** triggers por sentencia con tablas de transición en la BD. Capturan todo cambio sin depender de que el código se acuerde, pero ponen lógica en la BD (con funciones de esquema calificado para no romper `pg_restore`, informe 5.2) y suman filas en cada carga, sin medir. Decidió el arquitecto.
- **Consecuencias:**
  - seis flechas hacia `auditoria` en el C4 (acceso, configuración, vocabularios, piezas, adjuntos e importación);
  - **riesgo que hay que cubrir en el código:** una ruta nueva que escriba sin auditar incumple RNF-11 en silencio. Conviene una prueba que recorra las operaciones de escritura y verifique que cada una deja su registro;
  - **en la gratuita**, `audit_log` ocupó 41 MB con la carga inicial en el lab, de 1 GB de Neon (informe 5.2).
- **Se reabre si:** aparece un cambio sin auditar en las pruebas o en producción, o si, **en la gratuita**, `audit_log` amenaza la cuota de 1 GB de Neon.

### D-18: Arquitectura paralela en AWS para el prototipo (cerrada, 2026-10-19)

- **Contexto:** el curso pide un prototipo desplegado y entrega cuentas de AWS Academy Learner Lab. El prototipo no tiene que vivir para siempre. El destino propuesto para el museo sigue siendo la arquitectura gratuita, que está diseñada para costo cero (candidata a producción, G-01). Las restricciones del lab se verificaron el 2026-10-19 ([`aws-academico/plataforma.md`](aws-academico/plataforma.md), sección 2).
- **Decisión:** una segunda arquitectura, solo para el prototipo. Mantiene todo lo lógico (contexto, componentes, flujos, stack) y cambia solo la plataforma: el runtime, la BD, los objetos, el respaldo y la infraestructura. Se llama **AWS académica** (`aws-academico`) porque existe para cumplir el fin académico del curso. Cada arquitectura tiene **su propio modelo C4** (`gratuita/c4` y `aws-academico/c4`); el contexto, los componentes y la importación se repiten a propósito y se cambian juntos. Lo decidió el arquitecto.
  - **En la AWS académica**, la región es `us-east-1`.
- **Alternativas:**
  - **Un solo proyecto LikeC4 con tags por arquitectura:** evitaba repetir el contexto y los componentes, pero obligaba a filtrar cada vista por tag y mezclaba las dos arquitecturas en cada archivo. Se probó el 2026-10-19 y el arquitecto prefirió dos modelos.
  - **En la AWS académica, `us-west-2`:** también se permite, pero `us-east-1` es la misma región que la gratuita (D-06) y la que tiene el par de claves `vockey`.
- **Consecuencias:**
  - la documentación se separa en `gratuita/` y `aws-academico/`, cada una con su `c4/` y, desde el 2026-10-20, su propio `decisiones.md`;
  - un cambio lógico (persona, componente, dependencia) se hace en los dos modelos en el mismo commit (guía en `AGENTS.md`);
  - **en la AWS académica**, los recursos del proyecto llevan el prefijo `matp-`, porque la cuenta del lab tiene recursos de otro curso (INF384) y el crédito es compartido.
- **Se reabre si:** el curso exige que el prototipo sea la arquitectura de producción, o si el museo termina desplegando en AWS.

### D-24: Un solo código, con una entrada por plataforma (cerrada, 2026-10-19)

- **Contexto:** el destino es la arquitectura gratuita y el prototipo corre en AWS. El lab ya empaquetó la misma app como función de Vercel y como proceso para Render (informe 5.1).
- **Decisión:** una sola app de Hono con estos puntos de entrada:
  - `vercel.ts`: función de Vercel (gratuita);
  - `lambda.ts`: `streamHandle` de `@hono/aws-lambda` (AWS académica);
  - `node.ts`: proceso de Node, para el desarrollo local y el plan B en Render.

  Las diferencias entran por configuración y por dos adaptadores:
  - el de **acceso a medios**: token del Worker en la gratuita, URL prefirmada de lectura en la AWS académica (A-03);
  - el de **estáticos**: los sirve la plataforma en la gratuita, los sirve Hono en la AWS académica y en el plan B.

  S3 y B2 usan la misma API y la misma firma. **Decidió el arquitecto.**
- **Alternativas:** código solo para AWS. Hay menos que mantener, pero llevar el sistema al museo obligaría a rehacer los medios, el empaquetado y el respaldo.
- **Consecuencias:**
  - las reglas de serverless (tabla 6.4 del informe) valen en las dos;
  - el prototipo en Lambda las hace cumplir antes de llegar a Vercel;
  - toda prueba de medios corre contra los dos adaptadores.
- **Se reabre si:** una plataforma obliga a divergir en la lógica de negocio, no solo en la entrada o en los adaptadores.

### D-27: Umbral de RNF-04: 3 s (cerrada, 2026-10-20)

- **Contexto:** RNF-04 pide que la búsqueda por código exacto responda en poco tiempo con al menos 10 000 piezas. La ERS v2 (§3.2.1) dice 3 s. El lab fijó 5 s con D-08 (respuesta a P-04) y dejó pendiente corregir la ERS. Los documentos oficiales del curso dicen 3 s.
- **Decisión:** el umbral de RNF-04 es **3 s** en las dos arquitecturas. Reemplaza a D-08. **Decidió el arquitecto.**
- **Alternativas:** mantener 5 s (D-08). Obligaba a corregir la ERS y el resto de los documentos oficiales.
- **Consecuencias:**
  - ningún veredicto medido cambia, pero el margen se achica. El peor caso medido es de 2,7 s con una instancia nueva, en las dos arquitecturas: en AWS ([`aws-academico/plataforma.md`](aws-academico/plataforma.md), sección 6) y en la gratuita, con Neon dormido (informe 6.3). Los p95 en caliente están entre 134 y 289 ms;
  - el informe del lab y sus anexos están congelados y no se editan. Donde dicen 5 s para RNF-04, vale 3 s. Sus tablas ya muestran la columna de 3 s;
  - las pruebas de rendimiento y las condiciones de reapertura que citan RNF-04 se miden contra 3 s.
- **Se reabre si:** una medición del p95 pasa de 3 s en alguna de las dos arquitecturas, por ejemplo por el arranque en frío con BetterAuth o por el despertar de Neon.

### D-28: Stack de la SPA y contrato con la API (cerrada, 2026-10-20)

- **Contexto:** D-15 fija React con Vite y TypeScript, pero no el resto de la SPA ni cómo se entienden la SPA y la API. RNF-15 pide una API REST/JSON documentada. Empieza el código y el equipo necesita herramientas estándar, con documentación abundante. Toca RNF-01, RNF-02, RNF-03, RNF-08 y RNF-15.
- **Decisión:** **decidió el arquitecto**, sobre la propuesta del handoff 11.
  - **SPA:** React Router para las rutas, TanStack Query para los datos del servidor, react-hook-form para los formularios y **shadcn/ui con Tailwind** para los componentes. Los componentes de shadcn se copian al repo (`web/src/components/ui/`) y son nuestros.
  - **Esquemas compartidos:** los esquemas de zod viven en un paquete propio (`esquemas/`, `@matp/esquemas`). La API valida la entrada con ellos y la SPA, sus formularios: los mensajes de error son los mismos en los dos lados.
  - **API:** `@hono/zod-openapi`. Cada ruta declara su permiso, su entrada y sus respuestas, y la API publica el contrato en `/api/openapi.json` (RNF-15).
  - **Cliente:** la SPA llama a la API con `hono/client`, tipado con el tipo de la app (`AppType`). No hay generación de código.
- **Alternativas:**
  - **Mantine** como kit de UI: trae más resuelto (fechas, notificaciones, formularios), pero se personaliza menos. El arquitecto prefirió shadcn/ui;
  - **TanStack Router:** tiene rutas tipadas, pero es menos conocido que React Router;
  - **un cliente generado del OpenAPI** (`openapi-fetch`): desacopla la SPA del código de la API, pero suma un paso de generación;
  - **validar por separado** en la SPA y en la API: hay dos fuentes de verdad, que terminan diciendo cosas distintas.
- **Consecuencias:**
  - un cambio de contrato en la API (una ruta, un campo, un tipo) rompe la compilación de la SPA en el CI, y no en producción;
  - la SPA importa los tipos de la API, así que su `tsconfig` incluye los tipos de Node;
  - el bundle de la SPA pesa ~600 KB (~190 KB con gzip), suficiente para 10 usuarios en una red de oficina;
  - el CLI de shadcn agrega sus propias dependencias (`cn`, `shadcn`). Se usa con la versión fijada en `docs/desarrollo/componentes.md`.
- **Se reabre si:** el chequeo de tipos de la SPA con `hono/client` pasa de ~1 min en el CI (en ese caso, el cliente generado), o el museo pide una pantalla que shadcn/ui no resuelve sin mucho código propio.

### D-29: Estructura del código y herramientas de calidad (cerrada, 2026-10-20)

- **Contexto:** empieza el código del producto, con 4 desarrolladores. El repo es privado, con 2 000 minutos de Actions al mes, y el código es uno solo para las dos arquitecturas (D-24). El lab usaba npm workspaces y `tsx --test`. Toca RNF-11, RNF-17 y RNF-18.
- **Decisión:** **decidió el arquitecto.**
  - **Monorepo con pnpm workspaces:** `api/`, `web/` y `esquemas/`. La infraestructura (`infra/aws-academico/`) son scripts y Terraform, sin paquete. Se eligió pnpm por la cadena de suministro:
    - no ejecuta los scripts de instalación de las dependencias, salvo los de una lista blanca (`onlyBuiltDependencies`);
    - solo instala versiones publicadas hace al menos 7 días (`minimumReleaseAge`).
  - **TypeScript 6.0**, compartido por los tres paquetes.
  - **ESLint con typescript-eslint y Prettier.** ESLint usa reglas con información de tipos: la principal es `no-floating-promises`, porque una promesa sin `await` muere congelada al responder en Lambda y en Vercel. Prettier da el formato.
  - **Vitest.** Las pruebas de integración corren contra un **PostgreSQL 18 real con pgvector**: en Docker en local y como contenedor de servicio en el CI.
  - **Cada componente de D-16 es una carpeta de `api/src/`** con sus rutas (`rutas.ts`), su lógica y su SQL (`servicio.ts`) y sus pruebas (`*.test.ts`). Las migraciones son SQL plano y numerado en `api/migrations/`. Las tablas de BetterAuth se escriben en la migración, y una prueba verifica que la versión instalada no espera nada más.
  - **La API para Lambda se empaqueta con esbuild** en un solo archivo, sin `node_modules`.
- **Alternativas:**
  - **npm workspaces** (lab): no hay herramienta nueva, pero tampoco las protecciones de pnpm;
  - **Biome:** lint y formato en una herramienta rápida, pero su regla de promesas sin `await` todavía es experimental;
  - **TypeScript 7:** typescript-eslint todavía no lo soporta (acepta `<6.1`);
  - **`tsx --test`:** no sirve para la SPA;
  - **PGlite:** no necesita Docker, pero no es igual a PostgreSQL 18;
  - **`npm ci` con `node_modules` dentro del zip** (lab): con pnpm, los enlaces simbólicos complican el zip, y el paquete pesa más.
- **Consecuencias:**
  - las guías para los desarrolladores están en `CONTRIBUTING.md` y `docs/desarrollo/`;
  - en Windows Home, Docker Desktop necesita WSL2;
  - el CI tarda unos pocos minutos por corrida. Lo que llega solo a `docs/` o a Markdown no lo dispara;
  - BetterAuth no valida el esquema al arrancar cada instancia (`validateSchema: false`), porque eso alarga el arranque en frío (RNF-04). Lo valida la prueba.
- **Se reabre si:**
  - typescript-eslint soporta TypeScript 7: se sube;
  - el CI pasa de 10 minutos por corrida o los minutos del mes no alcanzan;
  - pnpm bloquea una dependencia necesaria y la lista blanca no lo resuelve.
