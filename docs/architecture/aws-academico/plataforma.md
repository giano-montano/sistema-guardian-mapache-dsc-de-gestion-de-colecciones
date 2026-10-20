# Arquitectura AWS académica: plataforma, restricciones y evidencia

Es la arquitectura paralela para el **prototipo del curso**, que corre en una cuenta de **AWS Academy Learner Lab**. Existe para cumplir el fin académico del curso y no tiene que vivir para siempre. El destino propuesto para el museo sigue siendo la arquitectura gratuita, candidata a producción y sujeta a un piloto ([`../gratuita/evaluacion-viabilidad.md`](../gratuita/evaluacion-viabilidad.md), G-01), y por eso las dos comparten un solo código (D-24).

Sus decisiones de plataforma (A-01 a A-06) están en [`decisiones.md`](decisiones.md), y las que valen para las dos arquitecturas (entre ellas D-18, que crea esta), en [`../decisiones.md`](../decisiones.md). Este documento guarda las restricciones y la evidencia que las justifican. Su modelo C4 está en [`c4/`](c4/), proyecto LikeC4 `aws-academico`.

**Todo lo de la sección 6 se midió**, el 2026-10-19, con el mismo método, el mismo código y el mismo dataset sintético que el lab. El prototipo completo se levantó en el Learner Lab con Terraform. El código, la infraestructura y los datos crudos están en la rama `lab-aws-academico`, que sale de `lab@3fa1058`:
- el informe: `results/RESULTS-aws-academico.md`;
- la infraestructura: `infra/aws-academico/`.

## 1. Qué es común y qué cambia

| Común a las dos arquitecturas (no se toca) | Propio de la AWS académica |
|---|---|
| Contexto: personas, sistema, Workers AI y Groq | El runtime: Lambda con Function URL, no Vercel (A-01) |
| Componentes de la API (D-16) y auditoría (D-17) | La BD: RDS for PostgreSQL `db.t4g.small`, no Neon (A-02) |
| Stack lógico: TypeScript, Node 22, Hono, BetterAuth, PostgreSQL 18 con pgvector, React con Vite (D-15) | Los objetos: S3, no B2, y la lectura de fotos por URL prefirmada, sin Worker (A-03) |
| Importación por bloques con lease y retoma; exportación en streaming; subida prefirmada; permisos y visibilidad en el SQL | El respaldo: backups automáticos de RDS más el versionado de S3, sin GitHub Actions (A-04) |
| SPA y API en el mismo origen, con cookie de primera parte | Infraestructura como código con Terraform (A-05) |

## 2. El Learner Lab, verificado

Se verificó el **2026-10-19** en la cuenta del arquitecto, de tres formas:
- **Lectura:** llamadas `describe`/`list` de solo lectura.
- **Simulación:** `iam simulate-principal-policy` sobre el rol `voclabs`.
- **Despliegue real:** del prototipo completo.

La fuente pública es el documento *AWS Academy Learner Lab – Foundation Services* de 2021, y está desactualizado (no incluye API Gateway ni ECS). La [guía del educador](https://d1.awsstatic.com/AWS%20Academy%20Learner%20Lab%20Educator%20Guide.pdf) describe las sesiones.

| Tema | Resultado | Cómo se verificó |
|---|---|---|
| Región | Solo `us-east-1` y `us-west-2` | Documento de 2021 |
| Sesión | 4 h, renovables. *End Lab* detiene los EC2, y *Start Lab* los vuelve a arrancar. Lo demás persiste. El gasto se ve arriba del lab (AWS Budgets, con hasta 8 h de retraso) | Guía del educador |
| IAM | **No se pueden crear roles** (`iam:CreateRole` denegado). `iam:PassRole` solo funciona sobre `LabRole`, que confían Lambda, ECS, EC2, Scheduler, API Gateway, RDS y otros | Simulación y lectura de la política de confianza |
| RDS for PostgreSQL | Versiones hasta la **18.6**. Se permiten `db.t4g.micro`, `small` y `medium`; sin Multi-AZ, sin Enhanced Monitoring y con hasta 100 GB gp2. Las T4g corren en modo *Unlimited*: sin créditos de CPU no se estrangulan, se cobra el excedente | Lectura, simulación y despliegue |
| pgvector en RDS 18.6 | **0.8.2**, instalado por la migración | Despliegue |
| Lambda | Permitida, con 1 000 ejecuciones concurrentes por cuenta | Lectura (`get-account-settings`) |
| Function URL pública con streaming | **Funciona.** Una cookie `Secure; HttpOnly` llega intacta. La IP del cliente viene en `x-forwarded-for` | Despliegue |
| Permisos de la Function URL | Hacen falta **dos**: `lambda:InvokeFunctionUrl` y `lambda:InvokeFunction`, este último limitado con `lambda:InvokedViaFunctionUrl`. Con solo el primero, la URL responde 403 | Prueba real y política resultante |
| **S3 Object Lock** | **Una SCP de la organización niega `s3:GetBucketObjectLockConfiguration`.** El recurso `aws_s3_bucket` de Terraform lo lee siempre y falla, aunque el bucket se cree | `terraform apply` |
| API Gateway, ECS, ELB, EC2, Beanstalk, Amplify, EventBridge y Scheduler | Permitidos | Simulación |
| S3, CloudFormation, SSM Parameter Store, Secrets Manager, KMS y ACM | Permitidos | Simulación y despliegue |
| **CloudFront** | **Denegado.** Ninguna regla de la política lo permite | Simulación y lectura |
| **Bedrock** | **Denegado,** en las dos regiones | Lectura y simulación |
| **App Runner** | **Denegado** | Lectura |
| Pricing API | Denegada: los costos de la sección 7 son de lista y no se consultaron | Lectura |

**La cuenta no está vacía.** Tiene recursos del curso INF384: la función `inf384-lab3`, un repositorio de ECR y el bucket `inf384-tfstate-*`. El crédito es uno solo para los dos cursos, y esos recursos **no se tocan**. Los nombres de este proyecto llevan el prefijo `matp-`.

## 3. Mapeo pieza por pieza

| Pieza | Gratuita | AWS académica | Por qué cambia o se mantiene |
|---|---|---|---|
| SPA | Estáticos en Vercel, mismo proyecto que la API (D-13) | Estáticos dentro del paquete de la Lambda, que la API sirve en `/` desde memoria y con gzip | Sin CloudFront no hay CDN delante de S3. Servirlos desde la Lambda mantiene un solo origen y la cookie de primera parte |
| API | Vercel Functions (Fluid) | Lambda con Function URL y streaming, 1 769 MB (1 vCPU), arm64 (A-01) | Vercel Functions también es serverless: se conservan las mismas reglas de código |
| BD | Neon Free | RDS for PostgreSQL 18.6, **`db.t4g.small`** (2 GB), acceso público con TLS obligatorio (A-02) | La Lambda no tiene IP fija, y la Function URL no hace streaming dentro de una VPC. `micro` no alcanza (sección 6) |
| Objetos | B2, privado y versionado | S3, privado (Block Public Access), versionado y cifrado (A-03) | La misma API S3 y la misma firma SigV4 |
| Lectura de fotos | El Worker de Cloudflare valida un token | URL prefirmada de lectura, de corta vida, que emite la API (A-03) | El Worker existía por el egress gratis de B2 hacia Cloudflare y por la CPU de Vercel. En AWS, la firma de S3 hace lo mismo que el token |
| Respaldo | GitHub Actions con `pg_dump` hacia B2 | Backups automáticos de RDS con recuperación a un punto en el tiempo, más el versionado de S3 (A-04) | El servicio gestionado lo trae sin una pieza más |
| Secretos | Variables del proyecto en cada proveedor | SSM Parameter Store (`SecureString`), leídos por la Lambda al iniciar | Ni en el código, ni en Terraform, ni en las variables de la función |
| Embeddings y LLM | Workers AI y Groq | Los mismos (A-06) | Bedrock está denegado |
| Infraestructura | Scripts por proveedor (`infra/` del lab) | Terraform, más la CLI para crear los dos buckets (A-05) | Levantar y bajar todo con un comando en sesiones de 4 h |

## 4. Qué límites desaparecen y cuáles aparecen

| Límite | Gratuita | AWS académica | Efecto |
|---|---|---|---|
| Cuerpo del request | 4,5 MB (Vercel) | 6 MB (Lambda) | Sigue sin pasar ningún archivo por la API: se sube con URL prefirmada |
| Respuesta | 4,5 MB, salvo streaming | 6 MB con buffer; **200 MB en streaming, a 2 MB/s pasados los primeros 6 MB** ([AWS](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)) | Las exportaciones siguen en streaming. El CSV de 20 000 piezas pesa 5,2 MB |
| Duración del request | 300 s | Hasta 900 s (el *timeout* de la función) | La importación sigue en bloques con lease y retoma: el request puede morir igual |
| CPU | 4 h de CPU activa al mes | Proporcional a la memoria: con 1 769 MB, 1 vCPU. Se paga por GB-s, no hay cuota | Desaparece la presión de la CPU activa. Se mantiene la carga diferida por el arranque en frío |
| Almacenamiento de la BD | 1 GB (Neon) | El disco que se asigne (≤ 100 GB en el lab) | Desaparece la presión de purgar por espacio. Se purga igual por higiene |
| Memoria de la BD | Neon escala su cómputo | Fija por clase: **la `micro` (1 GB) pagina a disco** durante una importación con usuarios buscando | Se usa `small` (2 GB) |
| Escala a cero de la BD | Neon se duerme a los 5 min | RDS siempre encendida, salvo que se detenga | No hay frío de BD, pero sí costo por hora (sección 7) |
| Egress de fotos | Gratis de B2 hacia Cloudflare | S3 cobra el egress a internet | Con el volumen de un prototipo, es despreciable |
| Sesión del entorno | No existe | 4 h. Las credenciales cambian en cada sesión | Condiciona el CI/CD (sección 8) |

## 5. Restricciones que AWS le impone al código

Se suman a las de la tabla 6.4 del informe, que siguen vigentes porque el destino es Vercel.

| Restricción | Consecuencia en la implementación |
|---|---|
| **Con la respuesta en streaming, la invocación espera a que el event loop quede vacío** | La entrada marca `context.callbackWaitsForEmptyEventLoop = false` en cada request. Sin eso, el pool de `pg` mantenía cada invocación abierta ~30 s y Lambda creaba una instancia nueva por request (sección 6). Es el equivalente de `attachDatabasePool` en Vercel |
| La Lambda se congela al responder | Nada se ejecuta después de responder. Es la misma regla que en Vercel |
| Entrada propia de Lambda | `streamHandle(app)`. El adaptador `hono/aws-lambda` está marcado como obsoleto: el código del producto usa `@hono/aws-lambda`. La app es la misma (D-24) |
| La SPA la sirve la Lambda | Los estáticos (`web/dist`) van en el zip, se leen una vez al iniciar y salen comprimidos. Llevan `Cache-Control` inmutable si tienen hash y `no-cache` si son `index.html`, y las rutas del cliente se reescriben a `index.html` |
| El origen es `*.lambda-url.us-east-1.on.aws` | BetterAuth usa esa URL como `baseURL` (en SSM, para no crear un ciclo función ↔ URL), y el CORS del bucket permite solo ese origen |
| IP del cliente | Viene en `x-forwarded-for`. El rate limit del login la toma de ahí |
| RDS pública | Conexión con `sslmode=verify-full` y el CA bundle de RDS dentro del paquete. Pool de 2 por instancia, porque cada instancia de Lambda abre las suyas |
| URL prefirmada de lectura | Corta vida, una por objeto, emitida después de autorizar la pieza. Las firma `LabRole`, con credenciales temporales (llevan `X-Amz-Security-Token`) |
| Secretos | En SSM Parameter Store (`SecureString`). La Lambda los lee al iniciar, en ~250 ms, antes de importar la app |
| Tareas periódicas | Si hacen falta (el barrido de lotes huérfanos o la conciliación de objetos), las dispara EventBridge Scheduler, que puede usar `LabRole`. Nunca un timer en el proceso |

## 6. Evidencia medida

Se midió el 2026-10-19 desde Lima (AS265691), con 20 000 piezas sintéticas, Lambda de 1 769 MB y RDS `db.t4g.small`, salvo donde se indica. El detalle está en `results/RESULTS-aws-academico.md` de la rama `lab-aws-academico`.

| Requisito | Prueba | Resultado | Gratuita (informe) |
|---|---|---|---|
| RNF-04 | p95 en caliente, n=100: by-code / list / attr / fts | **134 / 194 / 148 / 142 ms** ✓ | 253 / 289 / 266 / 252 ms |
| RNF-04 | Peor by-code con una instancia de Lambda nueva (n=5) | **2,7 s** ✓; Lambda tarda 1,3–1,7 s en iniciar, de ellos ~250 ms en SSM | 2,7 s (Neon dormido + función nueva) |
| RNF-05 | 10 clientes buscando durante una importación de 4 380 filas: p95 por fase | **≤ 173 ms, 0 % de 5xx** ✓. Con `db.t4g.micro`: **~10 s** ✗ (se queda sin memoria) | ≤ 331 ms |
| RF-28 | Importación de 4 380 filas (.xlsx / .xls) | 4,3–4,6 s / 4,6–5,0 s ✓ | 3,6 s / 3,7–4,9 s |
| RF-28 | Importación de 20 000 filas (9,9 MB, URL prefirmada) | 19,1 s (con `micro`), de 900 s ✓ | 11,4 s, de 300 s |
| RF-45, RF-48 | Exportación de 20 000 piezas: CSV / .xlsx / PDF, en streaming | 0,7–0,8 / 1,9–2,2 / 1,9–2,4 s ✓ | 0,9 / ≤ 3,2 / ≤ 2,7 s |
| RF-10, RNF-08, RNF-12 | Fotos con URL prefirmada: subida, lectura y 10 casos que deben fallar | **12/12** ✓. Lectura en caliente de 1,8 MB: p50 de 147 ms | 8/8 (Worker, en local) |
| RNF-19 | Proceso muerto con `SIGKILL` dentro del bloque 3 de 9 | Nada a medias; se retomó solo al consultar el lote; aplicado en 67,8 s ✓ | Validado en local |
| RNF-14 | Restauración de la BD a un punto en el tiempo, en una instancia nueva | Disponible en **13,2 min**; conteos idénticos, FTS y escritura OK ✓ | Dump de Neon restaurado en 5,4 s |
| RNF-07 | Conexión a RDS sin TLS | Rechazada (`no encryption`) ✓ | — |
| — | SPA en el mismo origen: bundle de 227 KB con gzip | ~135 ms en caliente; `index.html` con `no-cache`, assets con `immutable` | No medido |

**Hallazgos que cambiaron el diseño:**
1. **La SCP sobre S3 Object Lock.** Los buckets se crean con la CLI y Terraform gestiona su configuración (A-05).
2. **La invocación abierta 30 s.** Sin `callbackWaitsForEmptyEventLoop = false`, by-code tenía un p95 de 2,5 s y hubo 25 arranques en frío en 426 invocaciones. Con el arreglo: 134 ms y 1 arranque en 444 (A-01).
3. **`db.t4g.micro` no alcanza.** Durante la importación con 10 usuarios, la memoria libre bajó a ~100 MB, el swap subió a 185 MB y el p95 a ~10 s. Se usa `db.t4g.small` (A-02).
4. **El adaptador de Hono está obsoleto:** se usa `@hono/aws-lambda` (A-01).

## 7. Costos estimados

Son **precios de lista aproximados de `us-east-1`, no medidos.** La Pricing API está denegada en el lab, así que se confirman con el panel de gasto del lab.

| Recurso | Precio aproximado | Al mes |
|---|---|---|
| RDS `db.t4g.small` Single-AZ | ~0,032 USD/h | ~23 USD encendida todo el mes; mucho menos si se detiene fuera de las demos |
| Disco de RDS, 20 GB gp2 | ~0,115 USD/GB-mes | ~2,3 USD |
| IPv4 pública de la RDS | ~0,005 USD/h | ~3,6 USD |
| Créditos de CPU excedentes (modo *Unlimited*) | Solo si la CPU pasa la línea base sostenidamente | Céntimos con este uso |
| Lambda | Por GB-s y requests | Céntimos con el uso de un prototipo |
| S3 | ~0,023 USD/GB-mes | Céntimos, más el egress de las fotos |
| SSM Parameter Store (estándar) | Gratis | 0 |

**Riesgo:** la RDS es lo único que cobra mientras nadie la usa. *End Lab* no la detiene (la guía solo lo dice de los EC2). Se detiene con `aws rds stop-db-instance` fuera de las demos, y **AWS la vuelve a arrancar a los 7 días.**

## 8. Cómo condiciona el CI/CD

- **Las credenciales son temporales** (con session token) y cambian en cada sesión del lab. No se pueden crear usuarios de IAM ni proveedores OIDC.

  Así que un workflow de GitHub no puede desplegar con claves fijas. La respuesta es la **entrega continua** de A-07: el arquitecto abre el lab, carga las credenciales de la sesión como secretos del repo (`infra/aws-academico/cargar-credenciales.sh`) y hace el merge hacia `main`, que despliega (A-08). Levantar todo desde cero (`levantar.sh`, A-09) tarda unos 10 minutos, de los que la RDS se lleva 8.
- **El estado de Terraform** va en un bucket S3 propio del proyecto (`matp-tfstate-<cuenta>`), con bloqueo nativo de S3. Si se pierde la cuenta, se pierde todo, y para un prototipo es aceptable.
- **La operación del día a día** (desplegar, encender la BD, qué hacer si falla) está en [`docs/desarrollo/despliegue.md`](../../desarrollo/despliegue.md).

## 9. Lo que no se midió

- **EventBridge Scheduler para tareas periódicas:** está permitido, pero no hay tarea que programar hasta que se diseñe el barrido de lotes.
- **La búsqueda semántica con Workers AI desde Lambda:** queda fuera del núcleo, y su latencia tampoco se midió en la gratuita.
- **El gasto real del prototipo en el panel del lab.**
- **La SPA real:** se probó con un bundle de muestra del tamaño típico, porque todavía no existe.
