# Transición de la AWS académica a la gratuita

Esta guía dice qué hay que cambiar para que el código construido y probado en la AWS académica corra en la arquitectura gratuita. Sirve en dos casos:
- **Llevar el sistema al museo,** para el piloto o para producción (G-01, [`evaluacion-viabilidad.md`](evaluacion-viabilidad.md)), con el código del prototipo.
- **Abrir una rama para probar la gratuita** con el código del producto. La sección 7 dice cómo.

El diseño lógico es el mismo en las dos (D-18) y el código es uno solo (D-24). Por eso la transición **no reabre decisiones**: cambia la entrada, la configuración, dos adaptadores y la infraestructura. Si algo de la transición obliga a cambiar la lógica de negocio, se reabre D-24 con el arquitecto.

Fuentes:
- la gratuita: [`informe-laboratorio.md`](informe-laboratorio.md), tabla 6.4, y el [`runbook.md`](runbook.md);
- la AWS académica: [`../aws-academico/plataforma.md`](../aws-academico/plataforma.md), secciones 3 a 5;
- las decisiones: las generales en [`../decisiones.md`](../decisiones.md), las de la gratuita en [`decisiones.md`](decisiones.md) y las de la AWS académica en [`../aws-academico/decisiones.md`](../aws-academico/decisiones.md);
- el código de las dos entradas: `api/src/vercel.ts` en `lab@3fa1058` y `api/src/lambda.ts` en `lab-aws-academico`.

## 1. Lo que no cambia

- El contexto, los 12 componentes de la API (D-16), la auditoría en la transacción (D-17) y los flujos.
- El stack: TypeScript, Node 22, Hono, BetterAuth, PostgreSQL 18 con pgvector, y React con Vite.
- Los patrones que ya respetan los límites de la gratuita:
  - la subida con URL prefirmada que firma el tipo y el tamaño;
  - la importación en bloques con lease y retoma al consultar;
  - la exportación en streaming;
  - los permisos y la visibilidad en el SQL.
- Workers AI y Groq (D-02, A-06).
- **El modelo C4.** El de `gratuita/c4` ya describe el destino. La transición solo hace que el código y la infraestructura coincidan con él.

## 2. Mapa del cambio

| Pieza | AWS académica | Gratuita | Qué se hace |
|---|---|---|---|
| Entrada de la API | `lambda.ts`: `streamHandle`, secretos de SSM y SPA desde memoria | `vercel.ts`: `getRequestListener(app.fetch)` | Se usa la otra entrada (4.1) |
| SPA | La sirve la Lambda | La sirve Vercel como estático, en el mismo despliegue | Se apaga el adaptador de estáticos y se configuran las rutas (4.1) |
| Secretos | SSM Parameter Store | Variables cifradas del proyecto de Vercel, y secretos del Worker y de Actions | Se cargan con los scripts, sin mostrarlos (4.2) |
| BD | RDS 18 `db.t4g.small`, una conexión directa con `verify-full` | Neon Free: una conexión agrupada para la API y una directa para `COPY`, migraciones y `pg_dump` | Dos URLs y reglas del pooler (4.3) |
| Objetos | S3 con las credenciales temporales de `LabRole` | B2 con claves fijas por función, sin `deleteFiles` | Se cambian el endpoint, la región y las claves (4.4) |
| Lectura de fotos | URL prefirmada de GET (`MEDIA_READ_MODE=presigned`) | Token HS256 que valida el Worker (`worker`) | Se cambia el adaptador y se despliega el Worker (4.4) |
| Respaldo | Backups automáticos de RDS y versionado de S3 | `pg_dump` diario por GitHub Actions hacia el bucket de respaldos, y versionado de B2 | Se activa el workflow y se prueba la restauración (4.5) |
| Tareas periódicas | EventBridge Scheduler (hoy no hay ninguna) | Cron de Vercel, diario (4.6) | Solo si aparece una |
| Infraestructura | Terraform y `levantar.sh` | Scripts por proveedor del lab (`infra/` en `lab@3fa1058`) | Se traen y se renombran (4.7) |
| Despliegue | Desde la laptop, porque las credenciales del lab son temporales | Un workflow de GitHub Actions puede desplegar con tokens fijos | Se diseña con el CI/CD (4.7) |
| Logs | CloudWatch | **Una hora** de logs en Vercel Hobby, sin drains | Hay que contarlo en la operación (sección 3) |

## 3. Lo que AWS deja pasar y la gratuita no

Es la parte delicada. El prototipo es **más permisivo** que el destino: un código que pasa todas las pruebas en AWS puede fallar en Vercel o en Neon. Cada fila es una regla para el código, con su forma de detectarla antes de la transición.

| Tema | En AWS | En la gratuita | Qué falla si no se respeta | Cómo detectarlo desde AWS |
|---|---|---|---|---|
| Cuerpo del request | 6 MB | **4,5 MB** | Un JSON grande, por ejemplo un mapeo de importación o una corrección en lote, devuelve 413 | Que la propia API rechace los cuerpos de más de 4,5 MB en todos los entornos |
| Respuesta sin streaming | 6 MB | **4,5 MB** | Un reporte o un listado grande que se arma en memoria | Toda respuesta que pueda pasar de 1 MB va en streaming. Prueba con 20 000 piezas |
| Duración del request | 900 s | **300 s** | Una importación o una exportación que tarde más se corta | Se mide contra 300 s, no contra 900. Las 20 000 filas tardaron 19,1 s en AWS (con `micro`) y 11,4 s en Vercel |
| CPU | Se paga por uso; no hay cuota | **4 h de CPU activa al mes por cuenta.** Al agotarla, la API se pausa 30 días | Procesar imágenes, generar miniaturas en el servidor, logins frecuentes o muchos arranques en frío | Registrar la CPU por request (`Server-Timing: cpu`, como en el lab) y proyectar el mes. Nada de CPU pesada en la API |
| Concurrencia por instancia | **Un request por instancia** a la vez | **Fluid compute: varios requests a la vez en la misma instancia** | El estado global entre requests (variables de módulo con datos del usuario o del request) se mezcla. Y el CPU pesado en el hilo principal frena a los demás requests de la instancia | AWS **no lo revela**. Hay dos reglas: nada de estado por request fuera del contexto de Hono, y el parseo de Excel en un `worker_thread` (`PARSE_IN_WORKER=1`) aunque en Lambda no haga falta. La prueba de carga se corre en local con `node.ts`, que atiende requests concurrentes |
| Tamaño de la BD | 20 GB de disco | **1 GB** | Al llenarse, Neon bloquea las escrituras | Medir `pg_database_size` en cada prueba con 20 000 piezas. Purgar el staging, no guardar archivos en la BD, vigilar `audit_log` y los vectores (`halfvec` si hace falta) |
| BD encendida | Siempre, sin costo extra | **Escala a cero a los 5 min, con 100 CU-h al mes.** Al agotarlas, la BD queda suspendida hasta el mes siguiente | Todo lo que la mantenga despierta: un `/health` que consulte la BD, pings, tareas frecuentes o conexiones que nunca se cierran | `/health` no toca la BD. El pool suelta las conexiones ociosas. No hay tareas que despierten la BD fuera del horario |
| Tipo de conexión | Directa | **Agrupada** (PgBouncer en modo transacción) para la API | No funcionan: `SET` de sesión, `LISTEN`/`NOTIFY`, locks consultivos de sesión, `PREPARE` por SQL, cursores `WITH HOLD` ni tablas temporales que duren más de una transacción ([Neon](https://neon.com/docs/connect/connection-pooling)) | El lease de la importación vive en una columna, no en un lock consultivo. Sentencias sin nombre (`DB_NAMED_STATEMENTS=0`). `SET LOCAL` dentro de la transacción, nunca `SET` |
| Borrar objetos | `LabRole` puede borrar | **Las claves de la app no tienen `deleteFiles`** (D-14) | Un borrado de objetos que funciona en AWS falla en B2 | La app nunca borra objetos. Lo que sobra se limpia con el ciclo de vida del bucket |
| Claves de los objetos | Cualquier esquema: la firma fija la clave | **El Worker no consulta la BD:** solo puede verificar que la clave esté bajo la pieza del token | Si la clave no deriva de la pieza, el Worker no puede autorizarla | La clave lleva el id interno de la pieza, por ejemplo `p/<pieza>/...` (ver 4.4) |
| Lecturas de fotos fuera del Worker | El egress de S3 es despreciable | Toda lectura de B2 que no pase por Cloudflare gasta el egress gratis de B2, y en la API además gasta CPU y memoria de Vercel | Por ejemplo, un PDF con fotos armado en la API | Si una funcionalidad necesita leer fotos en el servidor, se consulta antes con el arquitecto |
| Restauración | Recuperación a un punto en el tiempo de RDS: nunca pasa por `pg_restore` | `pg_dump` y `pg_restore` | Una función sin el esquema calificado dentro de una columna generada rompe `pg_restore` (informe 5.2) | Correr `restore-test.ts` también en AWS, con un `pg_dump` de RDS |
| Logs | CloudWatch los guarda | **Una hora** en Hobby, sin drains | Un error de la noche anterior ya no se puede ver | La auditoría (D-17) y los estados de los lotes viven en la BD. Los errores que importan dejan un registro consultable, no solo una línea de log |

## 4. Los cambios, pieza por pieza

### 4.1 Entrada, empaquetado y SPA

- **La entrada es `api/src/vercel.ts`** (D-24): exporta `getRequestListener(app.fetch)` y no hace nada más. Lo propio de Lambda se queda en `lambda.ts`, fuera del paquete de Vercel:
  - la carga de SSM;
  - `callbackWaitsForEmptyEventLoop = false`;
  - los estáticos en memoria.
- **El equivalente de `callbackWaitsForEmptyEventLoop`** en Vercel es registrar el pool de `pg` con `attachDatabasePool` (`@vercel/functions`), para no dejar conexiones colgadas cuando la instancia se suspende (informe, tabla 6.4). El lab no lo usó, así que se prueba en la rama de la sección 7.
- **El empaquetado** sale de `infra/vercel/build-output.mjs` del lab, con la Build Output API:
  - `nodejs22.x`, `supportsResponseStreaming`, `maxDuration: 300` y la región `iad1`;
  - Fluid compute activado en el proyecto (`infra/vercel/project.mjs`).
- **Las rutas cambian respecto del lab.** El lab mandaba todo a la función. El producto, en este orden:
  1. los archivos estáticos que existen (`web/dist`, copiado a `.vercel/output/static`);
  2. `/api/*` hacia la función;
  3. el resto hacia `index.html`, porque el enrutamiento es del cliente (D-15).

  Con esto, los estáticos no gastan CPU activa.
- **Caché de los estáticos:** los assets con hash llevan caché inmutable e `index.html`, `no-cache`, como en `lambda.ts`. En Vercel se declaran en la configuración de rutas, no en el código.
- **Binarios nativos:** la Lambda es arm64. Si alguna dependencia trae binarios, el paquete de Vercel se arma en Linux, en CI, y no en la máquina de un integrante. `build-output.mjs` ya avisa cuando encuentra un `.node`.

### 4.2 Configuración y secretos

Todo entra por variables de entorno. `config.ts` lee `process.env` en cualquier entrada.

| Variable | AWS académica | Gratuita |
|---|---|---|
| `DATABASE_URL` | RDS, `sslmode=verify-full` con el CA de RDS | Neon, conexión **agrupada** |
| `DATABASE_URL_DIRECT` | — (la misma conexión) | Neon, conexión **directa** (`COPY`, migraciones, `pg_dump`) |
| `DB_POOL_MAX` | 2 (un request por instancia) | Más alto, porque Fluid atiende varios requests por instancia y el pooler de Neon acepta muchas conexiones cliente. Se ajusta en la rama de prueba |
| `DB_NAMED_STATEMENTS` | Indiferente | `0` |
| `S3_ENDPOINT`, `S3_REGION` | `s3.us-east-1.amazonaws.com`, `us-east-1` | El endpoint S3 de B2 en `us-east-005`, y `us-east-005` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Vacías: se usan las credenciales temporales de `LabRole` | La clave de la API en B2 (runbook 2.3) |
| `MEDIA_READ_MODE` | `presigned` | `worker` |
| `MEDIA_TOKEN_SECRET`, `MEDIA_WORKER_URL` | — | El secreto HS256, compartido con el Worker, y la URL del Worker |
| `MEDIA_QUOTA_BYTES` | Indiferente | 8 GB (tope propio, porque B2 sin tarjeta no deja fijar topes) |
| `BETTER_AUTH_URL` | La Function URL (`*.lambda-url.us-east-1.on.aws`) | El dominio de producción de Vercel (`<proyecto>.vercel.app`) |
| `AUTH_IP_HEADERS` | `x-forwarded-for` | El header de IP del cliente que entrega Vercel. Se verifica en la rama de prueba |
| `IMPORT_MODE`, `PARSE_IN_WORKER`, `RESUME_ON_READ`, `RESUME_ON_BOOT` | `inline`, —, `1`, `0` | `inline`, **`1`**, `1`, `0` (`infra/runtime-env.mjs`) |
| `SSM_PREFIX` | `/matp-lab/` | No existe |

- **Los secretos** se cargan con `infra/vercel/deploy.sh`, que los sincroniza sin mostrarlos. En Vercel se marcan como sensibles.
- **Despliegues de vista previa.** Si se conecta la integración de Vercel con Git, cada push a una rama que no es la de producción crea un despliegue de vista previa con las variables del entorno *Preview*.
  - Las variables de producción van **solo** en *Production*. Si no, una vista previa escribe en la BD del museo y gasta sus CU-h.
  - Si hacen falta vistas previas, usan otro proyecto de Neon, porque las cuotas son por proyecto (Anexo C.3).

### 4.3 Base de datos: de RDS a Neon

- **Proyecto en `aws-us-east-1`, con PostgreSQL 18.** La región no se cambia después (runbook 2.2).
- **Las extensiones son las mismas:** `pg_trgm`, `unaccent`, `vector` y FTS `spanish`. `check-extensions` tiene que pasar antes de migrar. pgvector es 0.8.2 en RDS y 0.8.x en Neon; si una migración usa algo nuevo de pgvector, se verifica en los dos.
- **Dos conexiones.** La API consulta por la agrupada. `COPY`, las migraciones y `pg_dump` van por la directa, como en el lab (las migraciones y `pg_dump` dependen de `SET`). El código de importación tiene que poder abrir la directa solo para el `COPY`.
- **TLS.** Neon exige TLS con un certificado de una CA pública, así que el bundle de RDS que va en el paquete de la Lambda no hace falta.
- **Presupuesto de espacio (1 GB).** La medición del lab con 20 000 piezas dio ~360 MB con vectores de 1 024 dimensiones (informe 5.2). Todo lo que la AWS académica sume después (tablas, índices, historial) hay que medirlo contra ese presupuesto.
- **Frío.** El primer request después de 5 minutos sin uso paga el despertar de Neon, entre 0,8 y 1,5 s. El peor caso medido, 2,7 s, cumple RNF-04 (3 s, D-27).
- **`ANALYZE` después de cada carga masiva**, igual que en AWS (informe 5.2).

### 4.4 Objetos y fotos: de S3 a B2, y el Worker

**Lo que cambia en el bucket:**
- **Claves por función, sin `deleteFiles`** (runbook 2.3). En AWS todo lo firma `LabRole`.
- **El ciclo de vida se traduce** a reglas de B2 con `infra/b2/setup.ts`, en vez de Terraform:
  - el prefijo `imports/` se borra a los 7 días;
  - las versiones ocultas de las fotos se borran a los 90 días (D-14). Esta regla todavía no está en el script (runbook 2.3, pendiente).
- **B2 versiona siempre:** borrar o sobrescribir deja la versión anterior oculta.
- **CORS en dos lugares:** el bucket, para la subida prefirmada, y el Worker, con `ALLOWED_ORIGINS`. Los dos con el origen de Vercel.

**La lectura pasa por el Worker** (`MEDIA_READ_MODE=worker`):
1. La API autoriza la pieza y emite un token HS256 de corta vida con la pieza, el alcance y la vigencia.
2. El Worker valida el token, verifica que la clave esté bajo esa pieza, firma la lectura hacia B2 y devuelve el objeto en streaming.

**Condiciones que el código tiene que cumplir desde el prototipo:**
- **El contrato entre la API y la SPA es el mismo en los dos modos.** La API devuelve las URLs listas para usar: la prefirmada en AWS, o la del Worker con su token en la gratuita. Así la SPA no sabe en qué plataforma corre, y el cambio vive solo en el adaptador de `adjuntos` (D-24).
- **Las claves derivan de la pieza.** El lab usaba `c/<colección>/p/<pieza>/` y metía la colección en el token. El acceso por colección ya no es un requisito (RF-52 es por acción), y si una pieza cambia de colección sus claves dejan de coincidir. El producto usa una clave bajo el id interno de la pieza, y el Worker verifica solo eso.
- **Los objetos que no son de una pieza** necesitan su propio alcance en el token. Por ejemplo, el logo de la institución (RF-59). El Worker del lab solo conoce piezas.
- **Los documentos (RF-11) también pasan por el Worker.** Se descargan con su tipo (PDF y otros) y con `Content-Disposition` de descarga. El Worker del lab solo se probó con imágenes.
- **Caché.** El Worker responde `private` con una vigencia corta. El token cambia en cada emisión, así que la misma foto se vuelve a bajar. Si se quiere aprovechar la caché del navegador, el token debe ser estable dentro de una ventana de tiempo. No es obligatorio: el egress hacia Cloudflare es gratis.

**El Worker se despliega** con `infra/cloudflare/setup.sh` (runbook 2.4). Pendiente heredado del lab: medir en la nube su CPU contra el límite de 10 ms por invocación (informe 6.7).

### 4.5 Respaldo: de los backups de RDS a GitHub Actions

| | AWS académica (A-04) | Gratuita (D-14) |
|---|---|---|
| BD | Backups automáticos, retención de 7 días y recuperación a un punto en el tiempo | `pg_dump -Fc` diario por la conexión directa hacia el bucket de respaldos. Se retienen 7 diarios y 28 días los semanales, por el ciclo de vida |
| Archivos | Versionado de S3 | Versionado de B2, con 90 días para deshacer |
| Error reciente | Recuperación a un punto en el tiempo | El historial de 6 h de Neon |
| Restauración | `restore-db-instance-to-point-in-time` | `pg_restore --no-owner --no-privileges` con el cliente de PostgreSQL 18 (runbook 4.2) |

- **El workflow** viene de `infra/backup/` del lab. Va en la rama por defecto, porque GitHub solo corre los cron desde ahí, con `ref` apuntado a la rama del producto y los secretos cargados con `github-setup.sh` (runbook 2.6).
- **El repo es de una cuenta de usuario,** no de una organización, porque Hobby no despliega desde repos privados de organizaciones (informe 6.7).
- **RNF-14 pide una restauración documentada** antes de la entrega: de la BD y de una foto. En AWS se hizo con la recuperación a un punto en el tiempo, y en la gratuita hay que repetirla con `pg_restore` y con el versionado de B2.

### 4.6 Tareas periódicas

Hoy no hay ninguna además del respaldo. Si aparece una:
- **En la gratuita va al cron de Vercel.** En Hobby solo corre **una vez al día**, con una precisión de ±59 min ([Vercel](https://vercel.com/docs/cron-jobs/usage-and-pricing)). Gasta CPU activa y despierta a Neon.
- Una tarea que en AWS corre cada hora con EventBridge **no tiene equivalente gratis**. Hay que rediseñarla como diaria o engancharla a una acción del usuario.
- El cron de Actions no sirve para frecuencias altas: gasta minutos y su horario no es puntual (Anexo B.9).

### 4.7 Infraestructura y despliegue

- **Terraform no se traduce.** La gratuita usa los scripts del lab (`infra/vercel`, `infra/b2`, `infra/cloudflare` e `infra/backup` en `lab@3fa1058`), que crean cada servicio desde cero y cargan los secretos sin mostrarlos.
  - Se traen al `infra/` del producto y se renombran: hoy se llaman `mapache-lab-*`.
  - El orden de aprovisionamiento es el del runbook, sección 2.
- **CI/CD.** En la gratuita, a diferencia del Learner Lab, los tokens son fijos. Un workflow de Actions puede desplegar por CLI: `vercel deploy --prebuilt --prod` y `wrangler deploy` (informe 6.7). Hobby permite 100 despliegues por día.
- **Las cuentas** son dedicadas, sin tarjeta, con segundo factor y a nombre del museo (runbook 1, P-01). La de la rama de prueba no puede ser la del museo (sección 7).

### 4.8 Autenticación y sesión

- **`baseURL` y orígenes de confianza de BetterAuth:** pasan al dominio de Vercel. El origen sigue siendo uno solo (D-13), así que la cookie sigue siendo de primera parte.
- **El límite de intentos de login** sigue en memoria y por instancia. Con Fluid, el reparto entre instancias es distinto al de Lambda, así que la regla se verifica de nuevo con el header de IP de Vercel (informe 5.8).
- **Las sesiones del prototipo no se migran.** Los usuarios vuelven a iniciar sesión.

## 5. Lo que se elimina al pasar a la gratuita

- **En el código:** la carga de SSM, `callbackWaitsForEmptyEventLoop`, los estáticos en memoria, el CA bundle de RDS y la lectura con URL prefirmada. Todo esto vive en `lambda.ts` o detrás de un adaptador. No se borra, porque el prototipo sigue existiendo: simplemente no entra al paquete de Vercel.
- **En la infraestructura:** `infra/aws-academico/` (Terraform, `levantar.sh`, `secretos.mjs` y `restaurar.ts`), que solo sirve para el Learner Lab.

## 6. Llevar los datos del prototipo (opcional)

Solo si hay que conservar lo que se cargó en AWS. Si eran datos sintéticos, se vuelve a importar el Excel y listo.

1. **BD:** `pg_dump -Fc` de RDS con un cliente de PostgreSQL 18. Antes, comprobar que el volcado restaurado quepa en 1 GB. Después, `pg_restore --no-owner --no-privileges` contra la conexión **directa** de Neon, `ANALYZE` y la verificación de `restore-test.ts`.
2. **Objetos:** copiar el bucket de S3 al de B2 **con las mismas claves**, por ejemplo con `rclone`, con el endpoint de cada lado.
   - Si las claves no derivan de la pieza (4.4), hay que reescribirlas y actualizar `media_object` en la misma operación.
   - El egress de S3 lo paga el crédito del lab. Con ~3 GB de fotos es poco.
   - Lo copiado tiene que caber en el tope de 8 GB.
3. **Usuarios:** los hashes de BetterAuth (scrypt) se mantienen, porque viajan en el volcado. Las sesiones se descartan.
4. **Datos reales (RNF-18):** si el prototipo tuvo datos reales del museo, moverlos es tratar datos personales. Se hace con las cuentas del museo y queda registrado en el manual técnico.

## 7. Probar la gratuita en una rama

**Para qué:** verificar con el código del producto lo que el lab dejó sin probar en la nube (informe 3.3 y 6.7) y lo que la sección 3 dice que AWS no revela.

**Cómo:**
1. **La rama** sale del commit del producto que se quiere probar, con un nombre como `lab-gratuita`, igual que `lab-aws-academico`. Subirla a origin se consulta con el arquitecto.
2. **Cuentas de prueba propias,** nunca las del museo, porque las cuotas son por cuenta o por proyecto (Anexo C.3): Vercel Hobby, un proyecto de Neon, una cuenta de B2 y una de Cloudflare, todas sin tarjeta.
3. **Aprovisionar** con el runbook, sección 2, en el mismo orden.
4. **Datos sintéticos** de `tools/synth`, con 20 000 piezas. Nunca el Excel real ni las fotos reales (RNF-18).

**Qué medir.** Se usa el mismo método del lab (informe 3.1): preflight, medición desde Lima y una fila por muestra.

| Prueba | Requisito | Umbral |
|---|---|---|
| Latencia en caliente y con instancia nueva y Neon dormido (by-code, list, attr, fts) | RNF-04 | p95 < 3 s |
| 10 clientes buscando durante una importación | RNF-05 | p95 < 3 s, 0 % de 5xx |
| Importación de 4 380 y 20 000 filas, .xlsx y .xls | RF-28 | < 300 s |
| Exportación de 20 000 piezas en CSV, .xlsx y PDF | RF-45, RF-48 | Termina en streaming, < 300 s |
| Fotos por el Worker **en la nube**: los casos que deben fallar, lectura y **CPU por invocación** | RNF-08, RNF-12 | Todos denegados; CPU < 10 ms |
| Proceso muerto a mitad de un lote | RNF-19 | Nada a medias; se retoma al consultar |
| Respaldo **disparado por Actions** y restauración con `restore-test.ts --latest`; restauración de una foto desde el versionado | RNF-14 | Restauración completa y verificada |
| Login y sesión desde el navegador, en el mismo origen | RF-50, RNF-07 | Cookie de primera parte; el límite de intentos usa la IP del cliente |
| `pg_database_size` después de la carga y de las pruebas | Neon, 1 GB | Con margen |
| Consumo de una semana de uso simulado: CPU activa de Vercel, CU-h de Neon y egress de B2 | RNF-13 | Proyección mensual < 50 % de cada cuota |

**Resultado:** se anota en `results/RESULTS-gratuita.md` de la rama, como en `lab-aws-academico`. Si algo no pasa, se escala al arquitecto con la evidencia antes de cambiar el diseño.

**Al terminar:** se dan de baja las cuentas de prueba, o se vacían y se dejan sin secretos activos.

## 8. Lista de verificación

- [ ] El paquete de Vercel no incluye nada de `lambda.ts` ni de `infra/aws-academico/`.
- [ ] Las rutas: estáticos, luego `/api/*` hacia la función, y el resto hacia `index.html`.
- [ ] `MEDIA_READ_MODE=worker`, el Worker desplegado y `MEDIA_TOKEN_SECRET` igual en la API y en el Worker.
- [ ] Las claves de los objetos derivan de la pieza, y la API le entrega URLs listas a la SPA.
- [ ] Dos URLs de Neon; sentencias sin nombre; nada que dependa de la sesión en la conexión agrupada.
- [ ] `PARSE_IN_WORKER=1`, y ningún estado por request fuera del contexto de Hono.
- [ ] `/health` no toca la BD.
- [ ] Las variables de producción solo en el entorno *Production* de Vercel.
- [ ] Claves de B2 por función, sin `deleteFiles`; el ciclo de vida de `imports/` y la regla de 90 días.
- [ ] El tope de 8 GB activo.
- [ ] El workflow de respaldo en la rama por defecto, con `ref` a la rama del producto, y una corrida a mano verificada.
- [ ] Una restauración documentada de la BD y de una foto (RNF-14).
- [ ] Las cuotas del Anexo C revalidadas, con la fecha de consulta.
