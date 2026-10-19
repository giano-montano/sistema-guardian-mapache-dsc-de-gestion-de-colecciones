# Informe técnico del laboratorio de arquitectura e infraestructura

| | |
|---|---|
| **Proyecto** | Sistema de Gestión y Digitalización de Colecciones Museográficas: Museo de Artes y Tradiciones Populares "Luis Repetto Málaga" |
| **Equipo** | Grupo 11, curso 1INF47 (PUCP, 2026-2) |
| **Nombre del producto** | Sistema Guardián Mapache DSC de Gestión de Colecciones |
| **Origen** | Rama `lab` del repositorio, cerrada en el commit `3fa1058` (2026-10-19). La primera versión es de `221cf39` (2026-10-09) |
| **Estado** | Informe final del laboratorio. No quedan experimentos ni pasos humanos pendientes |
| **Anexos** | [A. Evidencia medida](anexos/A-evidencia.md) · [B. Alternativas descartadas](anexos/B-alternativas.md) · [C. Presupuesto de cuotas](anexos/C-cuotas.md) |

---

## Resumen ejecutivo

**La pregunta.** El museo necesita un sistema web para catalogar unas 4 000 piezas (con un techo de 20 000), importar sus inventarios en Excel y guardar sus fotos. Tiene de 3 a 7 usuarios, **no tiene personal de TI** y **no puede pagar ni gestionar una tarjeta**. El laboratorio respondió esto:

> ¿Existe una combinación de servicios en la nube, gratuitos y sin tarjeta, que cumpla los requisitos exigibles del núcleo y que un museo sin TI pueda sostener? ¿Qué le impone esa combinación al diseño?

**La respuesta.** Sí existe, y con margen en todo lo que se midió. Los riesgos están identificados y acotados. La combinación salió **por descarte**: casi todas las alternativas cayeron en un filtro duro (piden tarjeta, entrenan con los datos, se pausan sin uso o les falta capacidad). Donde quedaron dos opciones, el runtime, se midieron las dos desde Lima.

| Pieza | Elección | En una línea |
|---|---|---|
| Cómputo de la API | **Vercel Hobby** (`iad1`, Fluid compute) | 1 vCPU y 2 GB por invocación, sin spin-up ni keep-alive. **Plan B: Render Free**, con el mismo código y también medido |
| Base de datos | **Neon Free** (`aws-us-east-1`, PostgreSQL 18) | Pasa el filtro de funciones (JSONB, FTS `spanish`, `pg_trgm`, `unaccent`, CTE) y trae pgvector. Escala a cero y despierta sola |
| Fotos, miniaturas y respaldos | **Backblaze B2** (US East, buckets privados) | Es la única opción con 10 GB gratis sin tarjeta (R2 la pidió) |
| Acceso a las fotos | **Worker de Cloudflare** | Proxy al bucket privado. Valida un token firmado por la API y no consulta la BD |
| Embeddings (búsqueda semántica) | **Cloudflare Workers AI**, `bge-m3` | Cuota diaria. Al pasarse falla, no cobra. No entrena con los datos |
| Respaldo | **GitHub Actions** diario: `pg_dump` → B2 | Ningún runtime gratuito puede correr `pg_dump` de forma programada |
| Base técnica | TypeScript sobre Node 22, Hono, `pg` sin ORM, BetterAuth, SheetJS, pdfkit, aws4fetch | Una sola app que se despliega como función (Vercel) o como contenedor (Render) |

**Los números que lo sostienen** (desde Lima, con 20 000 piezas sintéticas):
- **Búsqueda (RNF-04, umbral de 5 s):**
  - p95 de 252 a 289 ms en caliente;
  - peor arranque en frío de 2,7 s (BD dormida y función nueva).
- **Diez usuarios buscando mientras se importa (RNF-05):** p95 ≤ 331 ms y 0 errores de servidor.
- **Importación y exportación:**
  - importar 20 000 filas (9,9 MB) toma 11,4 s;
  - exportar 20 000 piezas a Excel o PDF toma ≤ 3,2 s.
- **Cuotas:**
  - CPU activa de Vercel: ~5 % de la cuota mensual;
  - Neon: ~36 % del almacenamiento;
  - B2: ~40 a 45 % hoy, y se llena en 5 o 6 años.

**Lo que esta elección le impone al producto:**
1. El Excel y las fotos **no pasan por la API**: se suben directo al almacenamiento con URLs firmadas.
2. Las respuestas grandes (exportaciones) salen **en streaming**.
3. La importación corre **dentro del request**, en bloques transaccionales que se pueden retomar, porque no hay procesos en segundo plano gratuitos.
4. La autorización (colección y campos visibles) se aplica **en el SQL**, también en la búsqueda semántica y en las exportaciones.
5. La API lleva **su propio tope de almacenamiento**, porque B2 sin tarjeta no deja fijar topes.
6. Las cuentas de producción deben ser **del museo y dedicadas**, y alguien tiene que **leer los avisos** (respaldo fallido, cuotas, pausas).

**Riesgos principales, aceptados y documentados:**
- **Los términos de Vercel Hobby** (*"non-commercial personal use only"*): si alguien cobra por mantener el sistema, se pasa al plan B.
- **B2 no tiene topes editables sin tarjeta.**
- **El cómputo de Neon se proyectó con un modelo**, no se midió.
- **No hay personal de TI que reaccione a un aviso.**

---

## Cómo leer este informe

**Tres lentes.** Cada bloque de la sección 5 separa:
- **Arquitectura de software.** Solo las decisiones de estructura que la infraestructura **condiciona** o que **condicionan** a la infraestructura: cómo se sube un archivo, dónde corre el trabajo pesado, dónde se aplica la autorización. El diseño que no depende del proveedor (modelo de datos, módulos, ORM, pantallas) **queda fuera** de este informe.
- **Infraestructura.** Los proveedores que dan cómputo, almacenamiento o servicios, con sus capas gratuitas y límites.
- **Stack técnico.** Lenguajes, frameworks y librerías, con lo que la infraestructura les exige.

**Identificadores.**
- `RF-xx` y `RNF-xx`: *Catálogo consolidado de requisitos v1.0* (27/09/2026) y ERS v2.
- `D-xx`: decisiones del laboratorio.
- `P-xx`: preguntas que respondió el arquitecto o la institución. **No son las P-xx de la ERS**, que son preguntas abiertas al museo.
- `E-xx`: experimentos.
- Las rutas de código que se citan (`api/`, `infra/`, `bench/`, `tools/`, `docker-compose.yml`) son de `lab@3fa1058`.
- Las D-xx y P-xx vienen de [`DECISIONS.md` en `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md).

**Evidencia.**
- Las cifras de este documento se copian del [Anexo A](anexos/A-evidencia.md), que da el comando y la fecha de cada una.
- Los crudos están en [`results/raw/` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/tree/3fa1058/results/raw).
- Toda cifra de capa gratuita vale **al 2026-10-08** (fecha de consulta) y cita su URL oficial en los anexos B y C.

---

## 1. El problema técnico

### 1.1 Punto de partida

Según el análisis AS-IS, el museo trabaja hoy con inventarios físicos, archivos Excel, bases de Access, unidades de Drive y carpetas de fotos. No hay una fuente única. Datos de partida:

- **Volumen:** ~4 000 piezas hoy y un techo de diseño de 20 000 (RNF-05). Las fotos pesan **~3 GB** y crecen **~1 GB por año** (P-06).
- **Usuarios:** de 3 a 7 reales. Se diseña para **10 concurrentes**. Trabajan de lunes a sábado de 07:00 a 19:00 en Lima (P-03).
- **Datos de origen:** un inventario en Excel de **46 columnas**, con tipos mezclados, celdas multilínea, varios códigos por pieza y formatos irregulares. Todo valor sin campo destino debe conservarse (RF-37).
- **Operación:** **sin personal de TI**. Nadie va a reactivar un servicio pausado, gestionar una facturación ni vigilar un panel.

### 1.2 Las tensiones

El problema técnico no es construir una aplicación web de catálogo, que es un problema conocido. Es construirla y **operarla** bajo cinco tensiones que se tiran entre sí:

1. **Costo cero sin tarjeta contra rendimiento.** Las capas gratuitas tienen límites que chocan con los requisitos:
   - la instancia se duerme;
   - la BD escala a cero;
   - la CPU es muy poca o se cobra por cuota mensual;
   - los cuerpos de request son chicos;
   - no hay procesos en segundo plano.

   Y los requisitos piden búsquedas en < 5 s, importaciones de miles de filas y exportaciones completas.
2. **Costo cero contra exposición a cobros.** Varias capas "gratuitas" piden una tarjeta, o cobran cuando se pasa el límite. Para el museo, una tarjeta que nadie gestiona es un riesgo de cobro sin dueño. Por eso RNF-13 se interpretó en su forma estricta: **sin tarjeta y sin exposición a cobros** (D-10).
3. **Sin TI contra servicios que piden atención.** Se descarta todo lo que exija intervención manual periódica: un proyecto que se pausa a la semana y se reactiva a mano, o una alerta que solo sirve si alguien actúa.
4. **Privacidad (Ley 29733, RNF-18).**
   - Ningún proveedor puede entrenar con los datos del museo.
   - En el propio laboratorio, **ningún dato real salió de la máquina del arquitecto**: todo lo que fue a la nube es sintético, generado a partir de las estadísticas del Excel real.
5. **Geografía.** Los usuarios están en Lima y casi todas las capas gratuitas útiles están en EE. UU. La latencia de red es un costo fijo, y la ubicación relativa entre runtime, BD y almacenamiento importa más que la distancia al usuario.

### 1.3 Qué no es este laboratorio

No diseñó el producto, no eligió un ORM de producción y no midió el LLM (Groq) ni el frontend. El esquema de datos del lab es el mínimo para medir: pieza, identificador, colección, lote, origen en JSONB, más lo que piden BetterAuth y la búsqueda semántica. El código del lab es **evidencia**, no una base de producción.

---

## 2. Requisitos que mandan

### 2.1 Filtros excluyentes (bloqueantes)

Si un proveedor no pasa uno de estos filtros, queda fuera sin más análisis.

| Filtro | Origen | Qué dejó fuera |
|---|---|---|
| **Costo cero sin tarjeta ni exposición a cobros** | RNF-13 (exigible), en su forma estricta (D-10) | Cloud Run, Cloudflare R2, AWS S3, GCS y Azure (piden tarjeta). Fly.io y Koyeb (sin capa gratuita útil). Railway (crédito insuficiente) |
| **No operable sin TI** | Contexto del museo (P-01) | Supabase (se pausa a la semana y se reactiva a mano), Qdrant (se suspende y se borra), Render Postgres (expira a los 30 días) |
| **No entrenar con los datos** | RNF-18, Ley 29733 | Gemini API en la capa gratuita (*"Used to improve our products: Yes"*) |
| **Funciones de PostgreSQL**: transacciones, JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish` y CTE recursivas | Decisión cerrada del grupo (búsqueda por atributos, tesauro jerárquico, normalización de códigos) | Cualquier BD que no sea PostgreSQL completo |
| **Objetos privados con referencias en la BD** | RNF-12, más RF-50 y RNF-08 (todo acceso autenticado y autorizado en el servidor) | Almacenamientos que exigen buckets públicos o no tienen API S3 |
| **Capacidad mínima**: ≥ 10 GB de objetos y BD para 20 000 piezas | P-07 y RNF-05 | Vercel Blob y Supabase Storage (1 GB) |
| **Embeddings de un proveedor externo**, nunca un modelo dentro de la API | Decisión cerrada del grupo | Modelos locales en el runtime |

### 2.2 Requisitos exigibles con impacto en la infraestructura

Se verificaron con una prueba. La columna **Bloque** remite a la sección 5.

| ID | Exigencia | Cómo se verificó | Bloque |
|---|---|---|---|
| **RNF-04** | Búsqueda por código exacto en < 5 s con ≥ 10 000 piezas; listados paginados | E1: de punta a punta desde Lima, en caliente y en frío provocado | 5.1, 5.2 |
| **RNF-05** | 20 000 piezas y 10 usuarios sin degradar RNF-04 | E1: 10 clientes buscando **mientras corre una importación** | 5.1, 5.3 |
| **RNF-13** | Nube sin pagos obligatorios | E7: consumo proyectado contra cada capa gratuita ([Anexo C](anexos/C-cuotas.md)) | Todos |
| **RNF-14** | Respaldo periódico de **BD y archivos** y restauración probada | E6: `pg_dump` → B2 y restauración completa (solo la BD; ver 5.7) | 5.7 |
| **RNF-08 / RF-57** | Autorización y visibilidad de campos en el servidor | E1/E4: denegaciones bajo carga; casos negativos del Worker de medios | 5.4, 5.5, 5.6 |
| **RNF-12 / RF-10** | Varias fotos por pieza en almacenamiento de objetos; la BD solo guarda referencias | E9: subida prefirmada y por el Worker, miniaturas, cuota de B2 | 5.5 |
| **RF-28** | Importar .xlsx y .xls | E1: los dos formatos, 4 380 y 20 000 filas | 5.3 |
| **RF-42 / RF-43** | Búsqueda por atributos con tesauro jerárquico y filtros combinados | E1/E2: CTE recursiva + FTS bajo carga | 5.2 |
| **RF-45 / RF-48** | Reportes y exportación a Excel y PDF | E8: 20 000 piezas, tiempo y memoria pico | 5.4 |
| **RNF-07** | HTTPS y secretos fuera del código | Todos los proveedores elegidos sirven por TLS; los secretos viven en `.env` y en los gestores del proveedor | 5.9 |
| **RNF-17** | Despliegue reproducible con configuración separada del código | Scripts de `infra/` que levantan cada servicio desde cero; toda variación entra por variables de entorno | 5.9 |

### 2.3 Deseables y fuera del núcleo que también se consideraron

| ID | Qué es | Por qué entró al lab |
|---|---|---|
| **RNF-19** (*Deseable*) | Una operación interrumpida no deja datos a medias | Condiciona el patrón de importación en un runtime sin procesos de larga vida (5.3) |
| **RF-49** (*Deseable*) | Exportar todo el catálogo en formato abierto | Es el peor caso de memoria de la exportación (5.4) |
| **Búsqueda semántica** (fuera del núcleo) | IA de valor agregado del grupo | Condiciona la BD (pgvector), el proveedor de embeddings y el filtro de permisos (5.6) |
| **LLM (Groq)** (fuera del núcleo) | IA del grupo | No se midió (D-09). Sus límites se registran en el Anexo C |

### 2.4 Parámetros de diseño

| Parámetro | Valor | Fuente |
|---|---|---|
| Umbral de RNF-04 | **5 s** (la ERS v2 dice 3 s; ver 2.5) | D-08, catálogo consolidado |
| Piezas | 20 000 (techo); ~4 000 hoy | RNF-05 |
| Usuarios concurrentes | 10 (de 3 a 7 reales) | RNF-05 |
| Fotos | ~3 GB hoy, +~1 GB/año; < 10 GB en total según P-07 | P-06, P-07 |
| Horario | Lunes a sábado, 07:00 a 19:00 (Lima) | P-03 |
| Origen de los usuarios | Lima; RTT a N. Virginia de ~124 ms | E0 |

### 2.5 Discrepancias documentales detectadas

Hay que corregirlas en los documentos del curso antes de derivar otros entregables:

1. **Umbral de RNF-04:** la ERS v2 (§3.2.1) dice **3 s** y el catálogo dice **5 s**. El arquitecto cerró en 5 s (D-08). **Pendiente:** corregir la ERS. Todas las mediciones también cumplen 3 s (ver 6.3).
2. **RNF-19 es *Deseable*** en el catálogo. El laboratorio lo trató como exigible porque condiciona el patrón de importación. El patrón se mantiene: cuesta poco y protege los datos.
3. **Referencias cruzadas del contexto del lab:**
   - `AGENTS.md` asocia "imágenes nunca públicas" a RF-50. En el catálogo, RF-50 es "Autenticar usuarios"; la privacidad de las imágenes sale de RF-50, RNF-08 y RNF-12 juntos.
   - "RIA-02" se usó como "embedding de la consulta en tiempo de ejecución", pero en la matriz ISO 29148 es la detección de inconsistencias con IA. La búsqueda semántica figura como **fuera del núcleo**.

---

## 3. Pruebas construidas

### 3.1 Método

- **Datos sintéticos fieles.**
  - `tools/profile-excel` extrae del Excel real solo estadísticas: tipos, tasas de llenado, cardinalidad y máscaras de formato.
  - `tools/synth` genera datasets de 4 380 y 20 000 filas con semilla fija.
  - `tools/compare-profile` mide la fidelidad: **46/46 columnas** dentro de tolerancia, y 531 caracteres por fila frente a 523 del real (A.2).
- **Un solo código en todos los entornos.** La misma app Hono corre en local (Docker), en Render (contenedor) y en Vercel (función). Lo que cambia entra solo por variables de entorno.
- **Medición de punta a punta desde Lima** (San Isidro, AS265691). Un *preflight* obligatorio verifica cuatro cosas antes de cada corrida:
  - el origen (ASN);
  - que el commit desplegado sea el commit local;
  - que el dataset sembrado coincida con su manifiesto;
  - las credenciales.
- **Evidencia del servidor.** Cada respuesta declara `Server-Timing` (app, db, dbconn, auth, cpu…) y el id y la secuencia de la instancia. El frío se clasifica con evidencia, no por la latencia.
- **Frío provocado.** En lugar de esperar a que se enfríe, Neon se suspende por su API y se fuerza una instancia nueva (con un despliegue en Vercel o un `restart` en Render).
- **Estadística.**
  - Se reportan el p95 con IC95 por bootstrap y el máximo.
  - Nunca se descartan atípicos.
  - Una fila por muestra en CSV, con fecha, origen, configuración y comando.
- **Alcance mínimo** (D-09 y recorte del 2026-10-08). En la nube se midió solo lo que podía cambiar una decisión, que era el runtime. Lo demás se validó **en local con el mismo código y contra B2 real**, o con la documentación oficial.

### 3.2 Catálogo de pruebas

| ID | Qué verifica | Requisitos | Dónde | Herramienta | Resultado |
|---|---|---|---|---|---|
| E0 | RTT desde Lima a regiones candidatas | Región (D-06) | Lima → AWS | `bench/rtt-aws.sh` | us-east-1: 124 ms; sa-east-1: 110 ms |
| F1 | Fidelidad del sintético | RNF-18 | Local | `tools/compare-profile` | 46/46 columnas |
| E1 | Runtime: latencia en caliente, búsqueda durante una importación, importación por fases, frío provocado y CPU activa | RNF-04, RNF-05, RF-28, RNF-13 | **Nube** (Vercel y Render) | `bench/latency`, `load`, `import`, `cold-forced`, `cpu-sample` | Cumplen los dos runtimes; se elige Vercel |
| E2 | PostgreSQL: filtro de funciones y frío de la BD | Filtro excluyente, RNF-04 | **Nube** (Neon) | `check-extensions`, `cold-forced` | Pasa; el frío suma de 0,8 a 1,5 s |
| E3 | Búsqueda semántica: latencia y filtro de permisos | Fuera del núcleo, RNF-08 | Local | `bench/latency --scenario semantic` | 13 ms (256 dims); la latencia en la nube no se midió |
| E4 | Worker de medios: casos negativos y lectura | RNF-08, RNF-12 | Local (`wrangler dev`) contra **B2 real** | `bench/media.ts` | Todo denegado (8/8) |
| E5 | Corte de facturación de GCP | RNF-13 | — | — | No aplica (D-10) |
| E6 | Respaldo y restauración completa | RNF-14 | Dump de Neon → B2 → restauración local, por script desde Lima (2026-10-19). El workflow de Actions no corrió | `infra/backup/backup.ts`, `restore-test.ts` | Dump de 18,2 MB; restauración en 5,4 s (A.8) |
| E7 | Cuotas: BD, cómputo y egress | RNF-13 | Nube (Neon) + modelo | `bench/storage`, `neon-usage`, `usage-model.json` | ≈ 360 MB de 1 GB; ≤ 78 CU-h de 100 (modelo) |
| E8 | Exportación de 20 000 piezas y búsqueda por atributos | RF-42/43, RF-45/48/49 | **Nube** (Vercel y Render) | `bench/export.ts` | ≤ 3,2 s en Vercel; ≤ 18,7 s en Render |
| E9 | Subida de fotos: prefirmada, por el Worker y miniaturas | RF-10, RNF-12 | Local contra **B2 real** | `bench/media.ts` | 403 si cambian el tipo o el tamaño firmados |
| D-05 | Parseo fuera del event loop con poca CPU | RNF-05 | Contenedor local con 0,1 CPU | `bench/load.ts` | p95 de 13,7 s → 1,5 s |
| RNF-19 | Corte a mitad de un lote y retoma | RNF-19 | Local | `bench/resilience.ts` | Retoma; invariantes OK |

### 3.3 Validez y limitaciones

Lo que **no** puede afirmarse con esta evidencia, y qué hacer al respecto:

| Limitación | Afecta a | Qué hacer en el producto |
|---|---|---|
| **Datos sintéticos.** Su forma es fiel, su contenido no | Calidad de la búsqueda semántica y del FTS en español; distribución real de códigos duplicados | Evaluar la calidad con datos reales **dentro de la infraestructura de producción**, ya con las cuentas del museo |
| **Validado solo en local**: RNF-19, Worker de medios, subida de fotos, disparo programado del respaldo, búsqueda semántica | Comportamiento en la nube; **CPU del Worker contra su límite de 10 ms**; latencia de Workers AI | Repetir en la nube en el primer despliegue del producto (ver 6.7). **Riesgo bajo:** el código y B2 son los reales, y lo que cambia en la nube no toca lo crítico. El Worker hace un HMAC y una firma SigV4 y pasa el cuerpo en streaming. La retoma de lotes vive en la BD, y Vercel solo cambia cómo muere el request. El respaldo ya corrió contra Neon y B2 reales, por script (A.8): falta que lo dispare Actions con los secretos. Workers AI no participa en la búsqueda por código (RNF-04) |
| **Un único origen de medición** (un ISP en San Isidro) | Latencias desde la red del museo | Medir desde el museo en la puesta en marcha |
| **Muestras pequeñas** en frío, importación y exportación (n = 2 o 3); latencia con n = 100 (el plan pedía ≥ 200) | Peor caso real del frío | Holgado frente a 5 s (peor caso: 2,7 s), pero no es un percentil |
| **Cómputo de Neon proyectado con un modelo**, no medido (la API de consumo no reflejó la sesión) | Riesgo de agotar 100 CU-h | Revisar el consumo real el primer mes (6.6) |
| **Spin-up de Render citado**, no medido | Plan B | Solo importa si se activa Render |
| **Precios y cuotas al 2026-10-08** | Toda la sección de costo | Revalidar en el alta de las cuentas institucionales (P-01): R2 mostró que la página de precios no basta |
| **Cuentas del lab personales**; la de Vercel compartida con otros proyectos | Cuotas por cuenta; términos de Hobby | En producción, cuentas dedicadas del museo |
| **No se probó**: frontend y sesión desde el navegador, LLM | Sesión con la SPA en el mismo origen (D-13) | Ver 5.8 |
| **RNF-14 pide respaldar también los archivos**, y el lab solo respaldó la BD | Restauración de las fotos desde el versionado de B2 (D-14) | Ver 5.7 |
| **~100 ms extra de Vercel** frente a Render, sin aislar (probablemente el salto por el borde de São Paulo) | Ninguna decisión | Ninguna |

---

## 4. Vista de la solución

Esta es la vista mínima: los contenedores que hubo que montar y el porqué de cada uno. No es un diseño de componentes.

```
Navegador (Lima)
 ├──► Vercel, mismo origen: SPA estática en / ............ (fuera del lab; D-13)
 ├──► Vercel iad1: API Node (Hono) en /api ─SQL──► Neon us-east-1 (PostgreSQL 18 + pgvector)
 │        ├─ embeddings de la consulta ─────────► Cloudflare Workers AI
 │        ├─ lee el Excel subido; firma URLs ───► Backblaze B2 (privado)
 │        └─ emite tokens de medios (JWT)
 ├──► B2 directo: PUT con URL prefirmada (Excel, fotos)
 └──► Cloudflare Worker de medios ──SigV4──────► B2 (GET de fotos y miniaturas)

GitHub Actions (cron diario) ── pg_dump ─────────► B2 (bucket de respaldos)
```

| Contenedor | Responsabilidad | Proveedor | Existe aparte porque… |
|---|---|---|---|
| API | Negocio, autorización, importación, exportación, emisión de tokens | Vercel Hobby (plan B: Render Free) | Es el único lugar con CPU suficiente para el login (scrypt) y el parseo de Excel |
| Base de datos | Piezas, auth, lotes, auditoría, vectores y referencias a objetos | Neon Free | Única fuente de verdad. Mantener los vectores aquí deja un solo filtro de permisos |
| Almacenamiento de objetos | Fotos, miniaturas, Excel subidos (7 días), respaldos | Backblaze B2 | Las fotos no caben en ninguna BD gratuita (RNF-12) |
| Worker de medios | Servir y recibir fotos del bucket privado, validando un token | Cloudflare Workers Free | El egress de B2 hacia Cloudflare es gratis, y las fotos no gastan CPU activa ni cuerpo de request de la API |
| Embeddings | Vectorizar el texto visible de las piezas y la consulta | Cloudflare Workers AI | No se puede correr un modelo dentro de la API (decisión cerrada, y además la CPU y la RAM no alcanzan) |
| Respaldo programado | `pg_dump` diario y retención | GitHub Actions | Ningún runtime gratuito corre `pg_dump` con cron |
| Frontend | SPA estática | Vercel Hobby, en el mismo proyecto y origen que la API (D-13; fuera del lab) | No existe aparte: comparte el origen para que la cookie de sesión sea de primera parte |

Los flujos que la infraestructura obliga a resolver de una forma concreta están en la sección 5:
- **Importación:** subida directa → API lee de B2 → bloques (5.3).
- **Exportación:** streaming (5.4).
- **Fotos:** token → Worker → B2 (5.5).
- **Búsqueda semántica:** embedding → pgvector filtrado (5.6).
- **Respaldo:** Actions → B2 (5.7).

---

## 5. Bloques: arquitectura, infraestructura, stack y resultados

### 5.1 Cómputo de la API

**Cubre:** RNF-04, RNF-05, RNF-13 y RNF-17.

**Arquitectura (condicionada por la infraestructura)**
- **Una sola aplicación y dos empaquetados:**
  - como **función** de Vercel (`api/src/vercel.ts`, con la Build Output API);
  - como **contenedor** para Render (`api/Dockerfile`).

  Toda diferencia entre entornos entra por variables de entorno (`IMPORT_MODE`, `RESUME_ON_READ`, `RESUME_ON_BOOT`…). *La impone* el riesgo de los términos de Hobby: el plan B tiene que activarse sin reescribir.
- **Nada depende del proceso.** No hay tareas "al arrancar" ni estado en memoria compartido entre requests. Fluid compute repartió la carga en 1 a 3 instancias, y el estado que importa (leases, lotes, sesiones) vive en la BD.
- **`/health` no toca la BD**, para que un monitoreo o un keep-alive no despierte a Neon ni gaste CU-h.
- **Sin keep-alive.** El peor frío de Vercel (2,7 s) cumple RNF-04 sin mantener nada despierto.

**Infraestructura**
- **Elegida:** Vercel Hobby, función en `iad1` (Washington D. C.) con Fluid compute. Da 1 vCPU y 2 GB por invocación, 300 s por request y 4 h de CPU activa al mes.
- **Plan B:** Render Free en Virginia (0,1 CPU, 512 MB), medido con el mismo commit.
- **Descartados:** Cloud Run (tarjeta), Fly.io, Railway, Koyeb (sin capa útil) y Cloudflare Workers (10 ms de CPU por request). Ver el [Anexo B.1](anexos/B-alternativas.md#b1-cómputo-de-la-api-runtime).

**Stack**
- Node 22 LTS y TypeScript (`tsc` en el build).
- Hono 4.13 con `@hono/node-server` 2.1. En Vercel, `getRequestListener(app.fetch)`.
- Compresión gzip en la app.
- Empaquetado propio para Vercel (`infra/vercel/build-output.mjs`): `tsc` más las dependencias de producción del lockfile. La función pesa 56 MB de un límite de 250 MB. La detección automática de framework no sirve porque el workspace se llama `api/`.

**Resultados** (Anexo A.3)

| Prueba | Vercel (elegido) | Render (plan B) | Umbral |
|---|---|---|---|
| p95 en caliente (by-code, list, attr, fts; n=100) | 252 a 289 ms | 147 a 183 ms | 5 s |
| p95 con 10 clientes durante una importación | ≤ 331 ms; 0 % de 5xx | ≤ 2 555 ms (durante el parseo); 0 % de 5xx | 5 s |
| Peor frío provocado (Neon dormido + instancia nueva) | 2,7 s | 1,3 s, más un spin-up de *"about one minute"* sin keep-alive | 5 s |
| CPU activa proyectada | ≈ 12 min/mes (≈ 5 % de 4 h) | — (750 h/mes; el keep-alive gastaría ≈ 312) | 50 % (condición de D-11) |
| CPU por operación | Login 124 ms; consulta de 4 a 6 ms; importación de 4 380 filas ~1 s; arranque ≤ 1,2 s | — | — |

**Tradeoffs y consideraciones**
- **Vercel contra Render.**
  - Vercel tiene 10 veces la CPU y no se duerme. La importación no mueve la búsqueda, y exporta de 3 a 7 veces más rápido.
  - Render tiene ~100 ms menos en caliente y un frío de BD más corto. Con 5 s eso no decide nada, y sin keep-alive incumple RNF-04 tras 15 min sin uso.
- **En Vercel, la cuota que manda es la CPU activa** (4 h/mes por **cuenta**). La espera de E/S no cuenta: las consultas a la BD y las llamadas a Workers AI son baratas. Lo caro es la CPU pura:
  - el login (scrypt);
  - el parseo de Excel;
  - las exportaciones;
  - los arranques en frío, que dominan la proyección.

  **No hay que mover a la API trabajo de CPU** que pueda ir en otro lado (miniaturas, procesamiento de imágenes, modelos).
- **Límites por request de Vercel:** 4,5 MB de cuerpo (de request **y** de respuesta, salvo streaming) y 300 s. Determinan los patrones de 5.3, 5.4 y 5.5.
- **Términos de Hobby** (P-05 = A, riesgo aceptado):
  - *"non-commercial personal use only"*. Si alguien cobra por mantener el sistema, deja de calificar: se pasa a Pro (de pago) o se activa Render;
  - Hobby **no tiene colaboración en equipo**, así que la cuenta del museo tendrá un solo titular.
- **Si se activa el plan B:**
  - con 0,1 CPU la app tarda 7,3 s en arrancar, y solo importar `better-auth` cuesta 4,8 s; los módulos pesados se cargan de forma diferida (ya se hace con `pdfkit`);
  - hace falta el keep-alive (Cron Trigger del Worker de medios, listo en `worker/src/index.ts`), que gasta ≈ 312 de las 750 h por workspace;
  - el ancho de banda de salida es de 5 GB/mes, y al pasarse suspende el servicio hasta el mes siguiente.
- **Borde de São Paulo.** Vercel enruta por `gru1` antes de llegar a `iad1`. Es probablemente el origen de los ~100 ms de diferencia; no se aisló.

### 5.2 Datos: PostgreSQL

**Cubre:** RNF-04, RNF-05, RF-41 a RF-43, RF-37, RNF-10, RNF-11 (por el espacio que ocupa la auditoría) y RNF-13.

**Arquitectura (condicionada por la infraestructura)**
- **PostgreSQL es la única fuente de verdad.** Ahí van las piezas, los usuarios y sesiones (BetterAuth), los lotes de importación, la auditoría, los vectores y las referencias a objetos. Las fotos y los archivos **no** van en la BD.
- **Se acepta que la BD escale a cero.** El primer request tras 5 min sin uso paga el despertar (+0,8 a 1,5 s). Mantenerla despierta gastaría ≈ 186 CU-h/mes contra 100 de cuota.
- **Dos conexiones:**
  - la **agrupada** (pooler de Neon) para la API, que en serverless abre conexiones desde varias instancias;
  - la **directa** para migraciones, `COPY` y `pg_dump`.
- **Escritura masiva con `COPY` y por lotes**, nunca fila por fila. Las columnas del Excel sin destino van a JSONB (RF-37).

**Infraestructura**
- **Elegida:** Neon Free, proyecto en `aws-us-east-1`, PostgreSQL 18.6. Da 1 GB por proyecto, 100 CU-h/mes y 5 GB de transferencia.
- **Plan B no ejecutado:** Supabase (E2b). Solo se corría si el frío de Neon tumbaba el umbral, y no lo hizo.
- Ver el [Anexo B.2](anexos/B-alternativas.md#b2-base-de-datos-postgresql).

**Stack**
- `pg` 8.23 (node-postgres) **sin ORM**: SQL plano con migraciones numeradas (`api/migrations/`) y un runner propio.
- `pg-copy-streams` 7 para `COPY`.
- Extensiones: `pg_trgm` 1.6, `unaccent` 1.1 y `vector` 0.8.6 (HNSW). FTS con configuración `spanish`.

**Resultados** (anexos A.4 y A.5)

| Prueba | Resultado | Umbral |
|---|---|---|
| Filtro excluyente (transacciones, JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish`, CTE recursivas) | **Pasa** | — |
| Atributos con tesauro (CTE recursiva) y FTS, p95 en Vercel | 266 ms y 252 ms | 5 s |
| Despertar de Neon dentro del primer request | +0,8 a 1,5 s (peor total: 2,7 s) | 5 s |
| Tamaño con 20 000 piezas | 166,6 MB sin vectores → **≈ 360 MB con bge-m3** (≈ 260 MB con `halfvec`) | 1 GB |
| Cómputo mensual | ≤ 78 CU-h (modelo, **no medido**) | 100 CU-h |

**Tradeoffs y consideraciones**
- **Frío de Neon.** La primera consulta del día, o después de 5 min sin uso, tarda de 2 a 2,7 s. Cumple, pero se nota.
  - Se podría precalentar la BD al abrir el login, con un ping que sí la toque.
  - Eso gasta CU-h: es una decisión de producto pendiente.
- **Lo que impide escalar a cero gasta CU-h.**
  - El pool del lab cierra conexiones ociosas a los 30 s (`idleTimeoutMillis`).
  - Un monitoreo con consultas periódicas, o una conexión que quede abierta, puede mantener despierto el cómputo.
- **El espacio crece por lugares poco obvios.**
  - `audit_log` (RNF-11) ocupó 41 MB con la carga inicial y crece con cada edición.
  - El staging de importación (70 MB) y los Excel retenidos en la BD (16 MB) hay que purgarlos.
  - Mitigación de vectores: `halfvec`.
- **Después de una carga masiva hay que correr `ANALYZE`.** Sin eso, la clasificación del lote pasó de 0,6 s a más de 30 s.
- **Funciones con el esquema calificado.** Una función sin esquema dentro de una columna generada rompe `pg_restore`, que corre con el `search_path` vacío.
- **Pooler.** Conviene mantener sentencias **sin nombre** (`DB_NAMED_STATEMENTS=0`). El lab tiene la prueba del pooler con prepared statements con nombre, pero no se reportó.
- **Versión.** Neon corre PostgreSQL 18.6 y el lab local usó 17. El entorno de desarrollo debe usar 18, y `pg_dump` necesita un cliente de la misma versión del servidor o más nueva.
- **La región del proyecto se fija al crearlo.** El primer proyecto del lab quedó por error en `us-east-2`. En producción hay que crearlo explícitamente en `aws-us-east-1`.
- **El historial de restauración de Neon (6 h) no es un respaldo** (ver 5.7).

### 5.3 Importación de Excel y trabajo pesado

**Cubre:** RF-28, RF-34 a RF-37, RF-39, RNF-05, RNF-09 y RNF-19 (*Deseable*).

**Arquitectura (condicionada por la infraestructura)**
- **El archivo no pasa por la API.** *Lo impone* el límite de 4,5 MB de Vercel: el Excel de 20 000 filas pesa 9,9 MB.
  1. `POST /imports/upload-url` devuelve una URL prefirmada.
  2. El navegador sube el archivo directo a B2 (prefijo `imports/`, que se borra a los 7 días).
  3. `POST /imports {key}` crea el lote, y la API lee el archivo desde B2.
- **Todo corre dentro del request.** *Lo impone* que ni Vercel Hobby ni Render Free tengan procesos en segundo plano. Las fases son las de la ERS:
  1. parseo;
  2. staging con `COPY`;
  3. clasificación;
  4. aprobación explícita (RF-36);
  5. aplicación.

  La aplicación va en **bloques de 500 filas**, cada uno en su propia transacción.
- **El parseo sale del event loop**, a un `worker_thread`. *Lo impone* la CPU compartida: en Render, con 0,1 CPU y todo en el hilo principal, el p95 de la búsqueda subió a 13,7 s durante el parseo. En Vercel también hace falta, porque Fluid atiende varios requests en la misma instancia.
- **Lease y retoma (RNF-19).**
  - Cada lote tiene un lease de 60 s que impide que dos ejecutores lo apliquen a la vez.
  - Si el request muere, el lote queda con el lease vencido. Como en Vercel no existe "al arrancar", **se retoma cuando alguien consulta el lote** (`GET /imports/:id`, `RESUME_ON_READ`). En Render se retoma al arrancar.

**Infraestructura**
- Función de Vercel (1 vCPU, 2 GB, 300 s) y bucket de B2.
- Ver el [Anexo B.7](anexos/B-alternativas.md#b7-segundo-plano-importación-y-reanudación).

**Stack**
- **SheetJS CE 0.20.3**, instalado **desde el CDN oficial**. El paquete `xlsx` de npm está congelado en 0.18.5 y tiene avisos de seguridad.
- `node:worker_threads` y `pg-copy-streams`.
- `aws4fetch` para firmar y leer en B2.

**Resultados** (Anexo A.3.1 y A.3.3)

| Prueba | Vercel | Render | Límite |
|---|---|---|---|
| 4 380 filas, .xlsx | 3,6 s (parseo 0,9 s) | 11,1 s (parseo 5,4 s); 1 de 2 intentos dio 500 | 300 s (Vercel) |
| 4 380 filas, .xls | 3,7 a 4,9 s | 12,0 a 12,3 s | — |
| 20 000 filas (9,9 MB, URL prefirmada) | **11,4 s** (4 % del tope) | No medido | 300 s |
| RSS pico | 294 MB (.xlsx) y 396 MB (.xls) | 181 y 241 MB | 2 GB y 512 MB |
| Búsqueda durante la importación (p95) | ≤ 331 ms | ≤ 2 555 ms | 5 s |
| Corte con `SIGKILL` en el bloque 3 de 9 (local) | Se retoma al consultar; invariantes OK | Se retoma sola al vencer el lease; invariantes OK | Sin datos a medias |

**Tradeoffs y consideraciones**
- **Margen.** 20 000 filas usan el 4 % de los 300 s. Si en el futuro hace falta más, las salidas son `waitUntil` o Vercel Workflows, que no se evaluaron.
- **Lotes huérfanos.** Un lote cortado solo se retoma si alguien lo consulta, y nada barre los leases vencidos. Hay que decidir el comportamiento visible para el usuario. Opciones:
  - el cron diario de Vercel Hobby llama a un endpoint de barrido;
  - el lote se retoma al abrir la pantalla de importaciones.
- **Lecturas de B2 que se cortan.** En Render, la descarga del Excel se cortó (`TypeError: terminated`) antes de crear el lote. No dejó datos a medias, pero el usuario vio un error.
  - La lectura necesita **reintento con backoff**, o lectura en streaming con reintento.
  - Conviene **un patrón común para toda llamada externa** (B2, Workers AI, Groq).
- **No guardar el archivo en la BD.** Por comodidad, el lab copia el Excel a `import_file` (bytea). Con 1 GB de Neon, el archivo debería quedarse en B2 con su ciclo de vida.
- **La aprobación (RF-36) separa el staging de la aplicación** en dos requests. Cada uno tiene su propio tope de 300 s y su propia retoma.
- **RNF-19 es *Deseable*,** pero el patrón (bloques transaccionales + lease) es barato y protege contra el corte más probable en serverless: que muera el request.

### 5.4 Exportación y reportes

**Cubre:** RF-45, RF-47, RF-48, RF-49 (*Deseable*), RNF-08 y RF-57.

**Arquitectura (condicionada por la infraestructura)**
- **Toda respuesta grande sale en streaming.** *Lo impone* el límite de 4,5 MB de respuesta de Vercel, que no aplica al streaming: el CSV de 20 000 piezas pesa 5,2 MB y el .xlsx, 4,5 MB.
  - **CSV:** se genera por páginas con *keyset*, con memoria acotada.
  - **PDF:** `pdfkit` en streaming.
  - **.xlsx:** el libro se arma en memoria y **se envía** en streaming.
- **La visibilidad se aplica en el servidor.** Las columnas ocultas para el rol se quitan antes de escribir (`visibleColumns`), y el filtro de colección va en el SQL.

**Infraestructura:** la función de Vercel (2 GB).

**Stack**
- SheetJS para el .xlsx.
- `pdfkit` 0.20, **cargado de forma diferida**: importarlo cuesta ~2 s con poca CPU, y solo se usa aquí.

**Resultados** (Anexo A.6, 20 000 piezas)

| Formato | Vercel | Render |
|---|---|---|
| CSV (5,2 MB) | 0,9 s; RSS 297 MB | 4,9 s; RSS 183 MB |
| .xlsx (4,5 MB) | ≤ 3,2 s; RSS 428 MB | ≤ 13,9 s; RSS 240 MB, sin reinicios |
| PDF (0,6 MB) | ≤ 2,7 s; RSS 410 MB | ≤ 18,7 s; RSS 224 MB |

**Tradeoffs y consideraciones**
- **La memoria del .xlsx crece con el número de filas.** Con 20 000 piezas ocupa el 21 % de los 2 GB de Vercel; en Render, el 47 % de 512 MB. Un escritor de .xlsx en streaming la acotaría, si algún día hace falta.
- **Cada exportación cuesta hasta ~3 s de CPU activa.** Con 20 al día, son ~60 s/mes en la proyección.
- **En streaming, el código HTTP ya se envió** cuando aparece un error a mitad de camino. El cliente tiene que detectar un archivo truncado.
- **Cualquier exportación nueva** (reportes por estado, por ubicación, de incompletos) debe reutilizar el mismo paginado con permisos para no filtrar campos ni colecciones.

### 5.5 Fotos y medios

**Cubre:** RF-10, RF-11 (*Deseable*), RNF-12, RNF-08, RF-50, RNF-13 y RNF-14 (archivos).

**Arquitectura (condicionada por la infraestructura)**
- **El bucket es privado, siempre.** Ninguna foto tiene una URL pública.
- **Lectura por un proxy en el borde.**
  1. La API autoriza la pieza y emite un **JWT HS256** de corta vida (300 s por defecto) con la pieza, la colección, el alcance (lectura o escritura) y la vigencia.
  2. El **Worker de Cloudflare** valida el token, comprueba que la clave esté bajo `c/<colección>/p/<pieza>/`, firma la petición a B2 con SigV4 y devuelve el objeto en streaming.

  **El Worker no consulta la BD.** *Lo imponen*:
  - los 10 ms de CPU por invocación;
  - evitar conexiones extra a Neon (CU-h);
  - el egress gratis de B2 hacia Cloudflare.
- **Dos caminos de subida.**
  - **URL prefirmada directa a B2.** La firma cubre el `content-type` y el `content-length` exactos, y B2 responde 403 si cambian.
  - **A través del Worker,** en streaming, con un token de escritura que fija la clave, el tamaño y el tipo.

  Después, `POST /media/complete` registra la referencia en la BD (RNF-12).
- **Las miniaturas se generan en el navegador** y se suben como un objeto más (`<clave>.thumb.webp`). *Lo impone* que Cloudflare Images pida suscripción, y que generarlas en la API gastaría CPU activa y chocaría con los 4,5 MB.
- **La API tiene su propio tope de almacenamiento:** 8 GB para fotos y miniaturas (`MEDIA_QUOTA_BYTES`, HTTP 507). *Lo impone* que B2 sin tarjeta no deje editar sus topes ni documente qué pasa al superar los 10 GB gratis.

**Infraestructura**
- **Backblaze B2**, región US East (`us-east-005`, Reston, Virginia). La región se elige **al crear la cuenta** y no se puede cambiar. Buckets `allPrivate` creados por script (`infra/b2/setup.ts`).
- **Cloudflare Workers Free** para el proxy.
- **Descartados:** R2 (pidió tarjeta), Vercel Blob y Supabase Storage (1 GB), y Cloudflare Images (suscripción). Ver el [Anexo B.5 y B.6](anexos/B-alternativas.md#b5-almacenamiento-de-objetos-fotos-miniaturas-respaldos).

**Stack**
- `aws4fetch` 1.0.20 para la firma SigV4. **La misma librería** se usa en la API, el Worker y el respaldo.
- `jose` 6 para firmar los tokens en la API. En el Worker se verifican **a mano con Web Crypto**, rechazando cualquier `alg` distinto de HS256.
- `wrangler` 4 para el Worker. En el Worker, `FixedLengthStream` y `UNSIGNED-PAYLOAD` para subir en streaming.

**Resultados** (Anexo A.7, **solo en local contra B2 real**)

| Prueba | Resultado |
|---|---|
| Casos negativos: sin token, firma alterada, vencido, de otra pieza, alcance de escritura, `alg:none`, B2 sin firma, prefirmada con otro tipo u otro tamaño | **Todos denegados** (8/8 en la corrida contra B2) |
| Lectura por el Worker (`wrangler dev`) | p50 9 ms en local; B2 responde a `Range` (206) e `If-None-Match` (304) |
| Subida prefirmada, por el Worker y con miniatura | Funcionan |
| Ocupación de B2 | ~4 a 4,5 GB hoy (3 GB de fotos, ~0,15 GB de miniaturas, ≤ 1 GB de dumps) de 10 GB. Se llena en 5 o 6 años |
| CPU del Worker por invocación en la nube | **No medido** (el Worker no se desplegó en el lab) |

**Tradeoffs y consideraciones**
- **Firmar el tipo y el tamaño en la URL prefirmada es obligatorio.** Por defecto, `aws4fetch` firma solo `host`, y entonces B2 acepta cualquier archivo: un usuario con una URL válida podría saltarse el tope (`allHeaders`).
- **Objetos huérfanos.** Una subida que nunca llama a `/media/complete` ocupa espacio en B2, pero no cuenta para el tope de 8 GB, que suma solo lo registrado. Hacen falta:
  - una **conciliación** periódica entre B2 y `media_object`;
  - o un prefijo temporal con ciclo de vida.
- **La clave lleva la colección** (`c/<col>/p/<pieza>/…`). Si una pieza cambia de colección, sus claves dejan de coincidir con el token. Hay que decidir si se re-copia o si cambia el esquema de claves.
- **El token viaja en la URL** (`?t=`). Puede quedar en logs y en el historial; por eso su vigencia es corta. La caché del navegador debe ser `private`.
- **Crecimiento.** Al ritmo de ~1 GB por año, B2 llega a 10 GB en 5 o 6 años. Opciones antes del tope:
  - guardar una versión de consulta comprimida de cada foto;
  - mover los respaldos a otro destino gratuito;
  - reevaluar el proveedor.
- **RNF-14 también pide respaldar los archivos.** Se cubre con el versionado de B2, sin una copia en otro proveedor (D-14, ver 5.7).
- **Hay que medir la CPU del Worker en la nube** antes de darlo por bueno. Validar el token y firmar con SigV4 son pocos HMAC, pero el límite de 10 ms no se verificó.
- **CORS:** el Worker tiene su propia lista de orígenes permitidos (`ALLOWED_ORIGINS`), que se configura junto con el frontend (5.8).

### 5.6 Búsqueda semántica e IA (fuera del núcleo)

**Cubre:** búsqueda semántica (fuera del núcleo), RNF-08, RF-57, RNF-16 y RNF-18.

**Arquitectura (condicionada por la infraestructura)**
- **Los embeddings vienen de un proveedor externo**, nunca de un modelo dentro de la API. Lo dice una decisión cerrada del grupo, y lo confirma la infraestructura: un modelo no cabe en la CPU activa ni en el arranque en frío de una función.
- **Los vectores viven en la misma BD** (pgvector). La búsqueda filtra por colección permitida y por bajas **en el mismo SQL** que la busca. Un servicio vectorial aparte devolvería ids, y la API tendría que volver a aplicar los permisos: dos fuentes de verdad para la autorización.
- **Solo se vectoriza lo que el rol de consulta puede ver** (`EMBED_FIELDS`: denominación, tipo, material, técnicas, descripción, procedencia, época). Así, la similitud no puede revelar campos ocultos (RF-57) ni datos personales (RNF-18).
- **La IA tiene que poder fallar** sin afectar al núcleo (RNF-16). La cuota de Workers AI y la de Groq fallan con un error al agotarse.

**Infraestructura**
- Cloudflare Workers AI con `@cf/baai/bge-m3` (1 024 dims, multilingüe), y pgvector 0.8.6 con HNSW en Neon.
- LLM: Groq (no medido).
- Descartados: Gemini (entrena con los datos en la capa gratuita), Jina (cuota única) y los servicios vectoriales aparte (Upstash, Pinecone, Qdrant, Vectorize). Ver el [Anexo B.3 y B.4](anexos/B-alternativas.md#b3-búsqueda-vectorial).

**Stack:** adaptadores en `api/src/embeddings/` y `api/src/vector/`. Solo se usan `cloudflare` y `pgvector`; el resto queda como evidencia.

**Resultados**

| Prueba | Resultado |
|---|---|
| Búsqueda pgvector (256 dims, local) | 13 ms |
| Reindexar 20 000 piezas | ≈ 0,92 M de tokens ≈ 990 neuronas, de 10 000 por día |
| Espacio con 1 024 dims | ≈ +195 MB (≈ 360 MB en total, de 1 GB) |
| Latencia de Workers AI sumada a la búsqueda, en la nube | **No medida** |

**Tradeoffs y consideraciones**
- **La latencia del embedding de la consulta se suma a cada búsqueda semántica.** Hay que medirla en la nube antes de comprometer un tiempo de respuesta.
- **Opciones abiertas, sin impacto en la arquitectura:**
  - `vector` o `halfvec`: la mitad de espacio a cambio de precisión;
  - `bge-m3` o `qwen3-embedding-0.6b`: mismo proveedor y mismo costo.

  Las dos se deciden con datos reales.
- **En producción, los datos reales sí salen hacia los proveedores** (Neon, Vercel, Workers AI). Lo que se vectoriza debe excluir datos personales, y el manual técnico debe registrar qué datos procesa cada proveedor y con qué finalidad (criterio de RNF-18).
- **Groq.** Al 2026-10-08, `llama-3.3-70b` y `llama-3.1-8b` aparecen con *Enterprise pricing*. La capa base ofrece `gpt-oss-120b` y `gpt-oss-20b` (30 RPM, 1K RPD). Hay que revisarlo, junto con su política de datos (no verificada en el lab), antes de diseñar las funciones de IA.

### 5.7 Respaldo y restauración

**Cubre:** RNF-14 (exigible) y RF-49.

**Arquitectura (condicionada por la infraestructura)**
- **El respaldo corre fuera del runtime.** *Lo impone* que ningún runtime gratuito pueda correr `pg_dump` con cron. Un trabajo programado hace `pg_dump -Fc` sobre la conexión directa y lo sube a un **bucket de respaldos aparte**.
- **Retención por ciclo de vida del bucket:** 7 días para los diarios y 28 para los semanales (los domingos se copia del lado del servidor).
- **Restauración probada.** Un script restaura el último dump en una BD vacía y verifica conteos, FTS y columnas generadas.

**Infraestructura**
- GitHub Actions: cron diario a las 07:00 UTC (02:00 en Lima). Usa ~60 de los 2 000 min/mes de un repo privado.
- Destino: B2.
- Según el arquitecto, el destino **no condiciona el stack**: `pg_dump` funciona con cualquier almacenamiento gratuito.

**Stack**
- `pg_dump` desde un contenedor `postgres:<versión del servidor>`, con `--no-owner --no-privileges`, porque los roles de Neon no existen en la BD de restauración.
- `infra/backup/backup.ts` y `restore-test.ts`.
- Los secretos del workflow los carga `infra/backup/github-setup.sh` con `gh secret set`, sin mostrarlos.

**Resultados:** el 2026-10-19 se corrió la cadena con los datos de la nube, por script desde Lima: dump de Neon (PostgreSQL 18) de 18,2 MB, subida a B2 en 2,1 s y **restauración completa en 5,4 s**, con conteos, FTS y columnas generadas OK ([A.8](anexos/A-evidencia.md#a8-e6-con-datos-de-la-nube-respaldo-y-restauración-rnf-14)). El workflow de Actions **no corrió**: está en `main`, sin secretos cargados.

**Tradeoffs y consideraciones**
- **RNF-14 pide respaldar la BD y también los archivos. Para los archivos se usa el versionado de B2** (D-14, decisión del arquitecto):
  - B2 guarda todas las versiones por defecto: borrar agrega un marcador y sobrescribir crea una versión nueva.
  - **Las claves de la API y del Worker no llevan `deleteFiles`.** Así nada en la app puede borrar una foto de forma permanente; RNF-10 ya prohíbe el borrado físico.
  - **Regla de ciclo de vida** para el prefijo `c/`: las versiones ocultas se borran a los **90 días**. Esa es la ventana para deshacer, y el espacio queda acotado (las versiones ocultas cuentan en los 10 GB).
  - **Restauración:** un script con una clave aparte, que sí tiene `deleteFiles` y vive solo en el runbook, quita los marcadores o recupera la versión previa y verifica contra `media_object`. Antes de la entrega final se documenta una restauración completa de BD y fotos.
  - **Riesgo aceptado:** las fotos y los dumps quedan en la misma cuenta de B2. Perder la cuenta o el proveedor se lleva las fotos sin copia. Si se reabre, la respuesta prevista es una segunda copia semanal en Koofr Free (10 GB, sin tarjeta) con `rclone`, cifrada en el cliente (D-14).
- **"Restauración probada" es el criterio de aceptación.** Hay que documentar al menos una restauración completa antes de la entrega final, y conviene una restauración de prueba periódica.
- **Un respaldo que falla en silencio no es un respaldo.** El aviso de fallo de GitHub llega al dueño del repo: tiene que ser una cuenta institucional que alguien lea (P-01).
- **El workflow del lab hace checkout de `ref: lab`.** Hay que apuntarlo a la rama del producto.
- **Versiones:** `pg_dump` debe ser igual o más nuevo que el servidor (PostgreSQL 18), y `pg_restore` conviene que sea de la misma versión. En A.8, la 17 leyó el dump de la 18, pero PostgreSQL no lo garantiza. El servicio `restore` local ya está en 18.
- **El historial de 6 h de Neon no reemplaza el respaldo.** Sirve para deshacer un error reciente, no para recuperarse de perder el proyecto.

### 5.8 Autenticación, sesión y frontend (no probado)

**Cubre:** RF-50 a RF-53, RNF-07 y RNF-08.

**Arquitectura (condicionada por la infraestructura): cerrada por D-13 (2026-10-18).**
- **La SPA y la API comparten origen** en el mismo proyecto de Vercel: la SPA en `/` y la API en `/api/*`. *Lo impone* la cookie de sesión de BetterAuth: con la SPA en otro sitio (por ejemplo, Cloudflare) y la API en `*.vercel.app`, sería una cookie de terceros, y los navegadores las bloquean cada vez más. Con un solo origen es de primera parte, la API no necesita CORS y nada depende de que el museo tenga dominio (P-01).
- **Consecuencia en el código:** todas las rutas de la API bajo `/api` (en el lab solo auth lo está).
- **Plan B:** si la API pasa a Render, un `rewrites` de Vercel hacia Render conserva el origen, o Hono sirve la SPA con `serveStatic`.
- El Worker de medios queda en otro origen y no se ve afectado: usa su propio token en la URL, no cookies.
- **Descartadas:** dominio propio común (depende de P-01; vuelve a ser opción si el museo tiene dominio), proxy desde un Worker de Cloudflare (una pieza más) y token *bearer* (queda expuesto al JavaScript de la página).

**Infraestructura:** Vercel Hobby, en el mismo despliegue que la API (`.vercel/output/static`). Lo estático no gasta CPU activa y usa una fracción mínima de los 100 GB de transferencia. No se midió en el lab.

**Stack**
- BetterAuth 1.7.7 con su hash por defecto: **scrypt** de `node:crypto` (N=16384, r=16).
- Cada login usa ~32 MiB de RAM en el threadpool de libuv y **124 ms de CPU** (medido en Vercel).

**Tradeoffs y consideraciones**
- **Límite de intentos de login.** BetterAuth permite 3 intentos cada 10 s por IP, en memoria y por instancia.
  - El personal del museo comparte la IP del NAT.
  - Fluid reparte entre instancias, así que el límite es inconsistente.
  - Hay que definir la regla, guardarla en un almacenamiento compartido si hace falta y configurar el header de IP correcto para Vercel (`advanced.ipAddress.ipAddressHeaders`).
- **El login es la operación de la API que más CPU gasta** (124 ms, contra 4 a 6 ms de una consulta). No hay que forzar logins frecuentes, porque las sesiones largas ahorran CPU activa.
- **`cookieCache`** (apagado en el lab) valida la sesión sin ir a la BD durante un tiempo. Ahorra viajes y CU-h a cambio de retrasar una revocación.
- **Importar `better-auth` es caro en el arranque** (4,8 s con 0,1 CPU). Pesa en los arranques en frío, sobre todo en el plan B.
- **HTTPS (RNF-07)** lo dan todos los proveedores. Los secretos van en el gestor de cada proveedor; en el lab estaban en texto plano en las variables del runtime (riesgo del lab).

### 5.9 Transversal: región, cuentas y operación sin TI

**Región (D-06).** Runtime, BD y almacenamiento van **co-ubicados en N. Virginia**: Vercel `iad1`, Neon `aws-us-east-1`, B2 US East y, como plan B, Render Virginia. La regla es co-ubicar el runtime con la BD, no con los usuarios. Desde Lima, el RTT a us-east-1 es de ~124 ms, y São Paulo ahorraría ~14 ms a costa de separar las piezas.

**Cuentas (P-01).** Producción irá en **cuentas institucionales del museo**, configuradas **en vivo con ellos**. Consecuencias:
- Cada alta se valida en el momento: R2 pidió tarjeta aunque su página anunciaba una capa gratuita.
- Las cuotas son por cuenta, workspace o proyecto, así que **las cuentas tienen que ser dedicadas** ([Anexo C.3](anexos/C-cuotas.md#c3-cuotas-compartidas-dependen-de-quién-es-dueño-de-la-cuenta)).
- Vercel Hobby no tiene colaboración en equipo, y la cuenta tendrá un solo titular.

**Reproducibilidad (RNF-17).** Los scripts de `infra/` (`vercel/`, `render/`, `b2/`, `cloudflare/`, `backup/`) levantan cada servicio desde cero y cargan los secretos por CLI sin mostrarlos. Son la base del **runbook de aprovisionamiento** que se ejecutará con el museo.

**Avisos que alguien tiene que leer.** Sin personal de TI, un aviso que nadie lee equivale a no tener la protección.

| Evento | Quién avisa | Consecuencia si nadie actúa |
|---|---|---|
| Respaldo fallido | GitHub (correo al dueño del repo) | Días sin respaldo |
| Cómputo de Neon agotado | Neon | BD suspendida hasta el mes siguiente |
| CPU activa de Vercel agotada | Vercel | API pausada 30 días |
| B2 cerca de 10 GB | **Nadie**: sin tarjeta no se editan los avisos. Solo el tope de la API (HTTP 507) | Riesgo de cobro o de corte |
| Cuota de Workers AI o de Groq | El propio error | Fallan las funciones de IA |

Definir el destinatario de cada aviso, y qué hace esa persona, es tarea del producto.

---

## 6. Conclusión

### 6.1 La elección, por lente

**Arquitectura de software.** Solo las decisiones que la infraestructura impone o que la condicionan.

| Decisión | La impone |
|---|---|
| Una sola app, desplegable como función o como contenedor, configurada por entorno | El riesgo de los términos de Hobby (plan B sin reescribir) |
| El Excel y las fotos van directo al almacenamiento con URL prefirmada; la API nunca recibe el archivo | 4,5 MB de cuerpo en Vercel |
| Importación dentro del request: parseo fuera del event loop y bloques transaccionales con lease que se retoman al consultar | Sin procesos en segundo plano gratuitos; CPU compartida; RNF-05 y RNF-19 |
| Exportaciones en streaming, con permisos aplicados en el SQL | 4,5 MB de respuesta en Vercel; memoria |
| Bucket privado detrás de un proxy en el borde, con token firmado por la API y sin acceso a la BD | 10 ms de CPU del Worker; egress gratis de B2 a Cloudflare; RNF-08 |
| Miniaturas generadas en el navegador | Cloudflare Images pide suscripción; la CPU activa de la API |
| Vectores en la misma BD, con un solo filtro de permisos | Cada servicio vectorial suma una cuenta, sus límites y una segunda autorización |
| Tope propio de almacenamiento en la API | B2 sin topes editables sin tarjeta |
| Respaldo como trabajo programado fuera del runtime | Ningún runtime gratuito corre `pg_dump` con cron |
| `/health` sin BD y sin keep-alive | Neon escala a cero, con 100 CU-h; Vercel no se duerme |

**Infraestructura.** Vercel Hobby (plan B: Render Free) · Neon Free · Backblaze B2 · Cloudflare Workers (medios) · Cloudflare Workers AI (embeddings) · GitHub Actions (respaldo) · el frontend estático va en el mismo proyecto de Vercel (D-13, no evaluado). Todo en N. Virginia.

**Stack técnico.**
- **Base:** TypeScript sobre Node 22 · Hono 4.13 · `pg` 8.23 + `pg-copy-streams` (sin ORM, SQL plano) · PostgreSQL 18 con `pg_trgm`, `unaccent`, FTS `spanish` y pgvector.
- **Auth y archivos:** BetterAuth 1.7.7 (scrypt) · SheetJS CE 0.20.3 (desde su CDN) · pdfkit 0.20 (carga diferida) · `jose` (JWT) · `aws4fetch` (SigV4 en la API, el Worker y el respaldo).
- **Despliegue:** `wrangler` 4 y la Build Output API de Vercel.

### 6.2 Por qué esta combinación

- **Casi todo salió por descarte.** Los filtros duros dejaron una sola opción viable en la BD, los objetos, los embeddings, la búsqueda vectorial y el respaldo:
  - sin tarjeta;
  - operable sin TI;
  - sin entrenamiento con los datos;
  - con PostgreSQL completo.
- **Solo el runtime tuvo un empate real.** Se midieron Vercel y Render desde Lima con el mismo commit, intercalados, y los dos cumplen el umbral de 5 s.
- **Ganó Vercel** porque no necesita keep-alive y tiene 10 veces la CPU: la importación no degrada la búsqueda y las exportaciones son de 3 a 7 veces más rápidas. Proyecta ~5 % de su cuota mensual de CPU.
- **Su costo es institucional, no técnico:** los términos de uso no comercial y la falta de cuentas de equipo. Por eso Render queda como plan B **medido y listo**, con el mismo código.

### 6.3 Trazabilidad: requisito → mecanismo → evidencia

| Requisito | Mecanismo | Evidencia | Estado |
|---|---|---|---|
| RNF-04 (< 5 s; también < 3 s) | Runtime co-ubicado con la BD; índices y FTS; paginación | p95 en caliente de 252 a 289 ms; peor frío 2,7 s (A.3.2, A.3.4) | ✓ medido en la nube |
| RNF-05 (20 000 piezas y 10 usuarios) | Parseo en `worker_thread`; Fluid reparte instancias | p95 ≤ 331 ms durante la importación; 0 % de 5xx (A.3.3) | ✓ medido en la nube |
| RNF-19 (*Deseable*) | Bloques transaccionales con lease; retoma al consultar | Corte en el bloque 3 de 9; invariantes OK (A.7) | ✓ local |
| RNF-13 | Capas gratuitas sin tarjeta; tope propio en B2 | [Anexo C](anexos/C-cuotas.md): todas las cuotas con margen | ✓ proyectado (Neon CU-h con modelo) |
| RNF-14 (BD) | `pg_dump` diario → B2 con retención; restauración verificada | Dump de Neon de 18,2 MB; restauración en 5,4 s (A.8) | ✓ con datos de la nube, por script; falta el disparo programado desde Actions |
| RNF-14 (archivos) | Versionado de B2; claves de la app sin `deleteFiles`; las versiones ocultas viven 90 días; script de restauración (D-14) | No medido | ◐ **diseñado, sin probar**; no cubre perder la cuenta de B2 (riesgo aceptado, 6.6) |
| RNF-08 / RF-57 | Permisos y visibilidad en el SQL (búsqueda, exportación, semántica); token por pieza en medios | 4xx esperados bajo carga (A.3.3); casos negativos del Worker denegados (A.7) | ✓ nube + local |
| RNF-12 / RF-10 | B2 privado; la BD solo guarda referencias (`media_object`); miniaturas en el navegador | Subidas prefirmada y por Worker; 403 si cambian el tipo o el tamaño (A.7) | ✓ local contra B2 |
| RF-28 | Subida prefirmada; SheetJS; `COPY` | .xlsx y .xls con 4 380 filas; 20 000 filas en 11,4 s (A.3.1) | ✓ medido en la nube |
| RF-37 | Columnas sin destino → JSONB | Pipeline de importación | ✓ |
| RF-42 / RF-43 | CTE recursiva, FTS `spanish`, `pg_trgm`, `unaccent`, JSONB + GIN | attr 266 ms; fts 252 ms (A.3.2); filtro de E2 (A.4) | ✓ medido en la nube |
| RF-45 / RF-48 / RF-49 | Exportación en streaming con visibilidad en el servidor | 20 000 piezas en ≤ 3,2 s; RSS ≤ 428 MB (A.6) | ✓ medido en la nube |
| RNF-07 | TLS de los proveedores; secretos fuera del repo | Configuración | ✓ (en el lab, secretos en texto plano en el runtime) |
| RNF-17 | Scripts de `infra/` y configuración por entorno | Despliegues del lab hechos con esos scripts | ✓ (falta el runbook con las cuentas del museo) |
| Búsqueda semántica (fuera del núcleo) | Workers AI + pgvector filtrado; solo campos visibles | 13 ms local; ≈ 990 neuronas por reindexación | ◐ falta la latencia en la nube |

### 6.4 Restricciones que la elección le impone al código

| Restricción | Valor | Consecuencia en la implementación |
|---|---|---|
| Cuerpo de request en Vercel | 4,5 MB | Ningún archivo pasa por la API: URL prefirmada a B2 |
| Cuerpo de respuesta en Vercel | 4,5 MB (salvo streaming) | Exportaciones y descargas grandes en streaming |
| Duración de un request en Vercel | 300 s | Todo trabajo largo en bloques que se puedan retomar |
| CPU activa de Vercel | 4 h/mes por cuenta | Nada de CPU pesada en la API (miniaturas, modelos). Sesiones largas. Pocos arranques en frío |
| Proceso sin larga vida | — | Nada "al arrancar" ni estado en memoria. Leases y estado en la BD. Rate limit compartido si hace falta. Pool de `pg` registrado con `attachDatabasePool` (`@vercel/functions`) para no dejar conexiones colgadas al suspenderse la instancia (el lab no lo usa) |
| Almacenamiento de Neon | 1 GB | Purgar staging y archivos; vigilar `audit_log` y los vectores; `halfvec` si hace falta |
| Cómputo de Neon | 100 CU-h/mes; escala a cero a los 5 min | `/health` sin BD; sin pings que la despierten; pool que suelte las conexiones |
| B2 | 10 GB gratis; sin topes editables | Tope propio de 8 GB; conciliación de huérfanos; retención de respaldos por ciclo de vida |
| URL prefirmada | Firma solo `host` por defecto | Firmar `content-type` y `content-length` |
| Worker de medios | 10 ms de CPU; sin BD | Toda la autorización va en el token; el cuerpo se pasa en streaming, sin tocarlo |
| Workers AI | 10 000 neuronas/día; falla al pasarse | Reindexaciones por lotes; la IA degrada sin romper el núcleo |
| Términos de Vercel Hobby | No comercial; sin equipo | Plan B listo; cuenta institucional con un solo titular |
| Región | N. Virginia | Toda cuenta nueva se crea en esa región (B2 y Neon la fijan al crearse) |

### 6.5 Consideraciones para la implementación

1. **Parseo de Excel fuera del event loop**, incluso con 1 vCPU (Fluid comparte la instancia).
2. **`ANALYZE` después de cada carga masiva.**
3. **Funciones SQL con el esquema calificado**, sobre todo en columnas generadas (si no, `pg_restore` falla).
4. **Reintento con backoff para toda llamada externa** (B2, Workers AI, Groq), con un patrón común.
5. **URLs prefirmadas con el tipo y el tamaño firmados.**
6. **Barrido de lotes huérfanos:** decidir entre un cron diario de Vercel y la retoma al abrir la pantalla.
7. **Rate limit del login:** definir la regla para una IP compartida y configurar el header de IP de Vercel.
8. **Un solo origen para la SPA y la API** (D-13): la API bajo `/api/*` y la SPA como estático del mismo despliegue (5.8).
9. **Permisos y visibilidad en el SQL** en toda consulta nueva: búsquedas, exportaciones, reportes y semántica.
10. **Solo campos visibles y sin datos personales** en lo que se vectoriza.
11. **Módulos pesados con carga diferida** (`pdfkit` ya lo está; `better-auth` pesa en el arranque).
12. **Nada de archivos en la BD:** en B2 con ciclo de vida.
13. **Conciliar B2 contra `media_object`** para no exceder el tope con huérfanos.
14. **Versión de PostgreSQL alineada** (18) entre desarrollo, Neon y `pg_dump`.
15. **El workflow de respaldo**, apuntado a la rama del producto y con una cuenta que lea los avisos.

### 6.6 Riesgos aceptados y condiciones de reapertura

| Riesgo | Señal a vigilar | Reabre si… | Respuesta prevista |
|---|---|---|---|
| Términos de Vercel Hobby (P-05 = A) | Cambio en quién mantiene el sistema | Alguien cobra por mantenerlo | Vercel Pro (de pago) o **activar Render** (mismo código; keep-alive listo) |
| CPU activa de Vercel | Uso mensual en el panel de Vercel | > 50 % de las 4 h | Revisar los arranques en frío y el login; evaluar Render |
| Cambios en la capa Hobby | Página de planes | Se recortan las cuotas o los límites | Revalidar contra el Anexo C |
| Cómputo de Neon (proyectado, no medido) | Consumo de CU-h el primer mes | Proyección > 100 CU-h | Revisar qué impide escalar a cero; evaluar Supabase (E2b) |
| Espacio de Neon | `pg_database_size` | Se acerca a 1 GB | Purgas, `halfvec` |
| Frío de Neon | Latencia del primer request | Primer request > 5 s | Precalentar al abrir el login; E2b |
| B2 sin topes ni avisos editables | Suma de `media_object` + dumps | Se acerca a 8 GB | Versión comprimida, mover los respaldos o reevaluar el proveedor |
| Workers AI | Errores de cuota; latencia | La latencia del embedding hace pasar el umbral | `halfvec` / otro modelo / caché de consultas |
| Fotos y dumps en una sola cuenta de B2 (D-14) | Avisos o cambios de la cuenta de B2 | Problema con la cuenta, o el curso no acepta el versionado como respaldo de archivos | Segunda copia semanal en Koofr Free con `rclone`, cifrada (D-14) |
| Sin TI que lea los avisos (P-01) | — | — | Destinatario explícito por aviso y runbook de qué hacer |
| Capas gratuitas que cambian sin aviso | Revalidación en cada alta | Un servicio pide tarjeta o cambia sus cuotas | Repetir el descarte con el Anexo B |

### 6.7 Lo que el laboratorio no cerró y conviene cerrar pronto

Solo lo que toca la infraestructura. Lo demás es diseño del producto.

Cerrado después del informe: autenticación entre dominios (D-13, 5.8) y respaldo de archivos (D-14, 5.7). El repo del producto será de una **cuenta de usuario de GitHub, no de una organización**: según el foro de Vercel, Hobby no despliega desde repos privados de una organización (<https://community.vercel.com/t/why-cant-hobby-accounts-deploy-from-organizations/10015>, 2026-10-09). El pipeline de CI/CD concreto se pospone para el producto: un solo GitHub Actions que despliega por CLI.

1. **Restauración documentada de BD y fotos** antes de la entrega final (criterio de RNF-14; D-14). La parte de la BD ya pasó con un dump de Neon (A.8): falta repetirla con el respaldo programado y documentarla.
2. **Desplegar en la nube lo que solo se validó en local** (riesgo bajo, ver 3.3):
   - el Worker de medios, con su CPU contra los 10 ms;
   - el workflow de respaldo: la cadena se probó por script (A.8), pero el workflow de `main` **nunca corrió con éxito**, porque el repo no tiene los secretos cargados (falló del 2026-10-09 al 18 con *"Falta DATABASE_URL_DIRECT"*). Se desactivó el 2026-10-18. En el producto lleva los secretos de las cuentas del museo y `ref` apuntado a la rama del producto;
   - la latencia de Workers AI;
   - la retoma de lotes en Vercel.
3. **Avisos y runbook de aprovisionamiento:** hay un borrador en [`runbook.md`](runbook.md). Falta completarlo con las cuentas del museo (5.9).
4. **Precalentar Neon o no** (5.2).

---

## Glosario

| Término | Significado |
|---|---|
| **Arranque en frío** | Primer request que encuentra la instancia o la BD apagada y paga su encendido |
| **CU-h** (Neon) | Unidad de cómputo × hora: lo que consume la BD mientras está despierta |
| **CPU activa** (Vercel) | Tiempo de CPU realmente usado; la espera de red o de BD no cuenta |
| **Egress** | Datos que salen de un proveedor hacia afuera; algunos lo cobran |
| **Escala a cero** | El servicio se apaga solo tras unos minutos sin uso y se enciende con el siguiente request |
| **Fluid compute** | Modo de Vercel en que una instancia atiende varios requests a la vez y se reutiliza |
| **Keep-alive** | Pings periódicos para que un servicio no se duerma; es una práctica tolerada, no una garantía |
| **Lease** | Reserva con vencimiento sobre un lote: impide que dos procesos lo apliquen a la vez y permite retomarlo si uno muere |
| **p95** | El 95 % de las respuestas tardó esto o menos |
| **SigV4** | Esquema de firma de peticiones de la API S3 |
| **Staging** | Estado intermedio de una importación, antes de aprobarla y aplicarla |
| **URL prefirmada** | URL temporal que permite subir o bajar un objeto concreto sin credenciales, con las condiciones que se firmaron |
