# Arquitectura en AWS: plataforma, restricciones y mapeo

Es la arquitectura paralela para el **prototipo del curso**, que corre en una cuenta de **AWS Academy Learner Lab**. No tiene que vivir para siempre. El destino de producción sigue siendo la arquitectura gratuita ([`../gratuita/informe-laboratorio.md`](../gratuita/informe-laboratorio.md)), y por eso las dos comparten un solo código (D-24).

Las decisiones están en [`../decisiones.md`](../decisiones.md), de D-18 a D-25. Este documento guarda la evidencia y las restricciones que las justifican. El modelo C4 está en [`../c4/`](../c4/): las vistas `*-aws` son de esta arquitectura.

## 1. Qué es común y qué cambia

| Común a las dos arquitecturas (no se toca) | Propio de AWS |
|---|---|
| Contexto: personas, sistema, Workers AI y Groq | El runtime: Lambda con Function URL, no Vercel (D-19) |
| Componentes de la API (D-16) y auditoría (D-17) | La BD: RDS for PostgreSQL, no Neon (D-20) |
| Stack lógico: TypeScript, Node 22, Hono, BetterAuth, PostgreSQL 18 con pgvector, React con Vite (D-15) | Los objetos: S3, no B2, y la lectura de fotos por URL prefirmada, sin Worker (D-21) |
| Importación por bloques con lease y retoma; exportación en streaming; subida prefirmada; permisos y visibilidad en el SQL | El respaldo: backups automáticos de RDS más el versionado de S3, sin GitHub Actions (D-22) |
| SPA y API en el mismo origen, con cookie de primera parte | Infraestructura como código con Terraform (D-23) |

## 2. El Learner Lab, verificado

Se verificó el **2026-10-19** en la cuenta del arquitecto, de tres formas:
- **Lectura:** llamadas `describe`/`list` de solo lectura.
- **Simulación:** `iam simulate-principal-policy` sobre el rol `voclabs`.
- **Prueba real:** una Lambda con Function URL, creada y borrada con permiso del arquitecto.

La fuente pública es el documento *AWS Academy Learner Lab – Foundation Services* de 2021, y está desactualizado (no incluye API Gateway ni ECS). La [guía del educador](https://d1.awsstatic.com/AWS%20Academy%20Learner%20Lab%20Educator%20Guide.pdf) describe las sesiones.

| Tema | Resultado | Cómo se verificó |
|---|---|---|
| Región | Solo `us-east-1` y `us-west-2` | Documento de 2021 |
| Sesión | 4 h, renovables. *End Lab* detiene los EC2, y *Start Lab* los vuelve a arrancar. Lo demás persiste. El gasto se ve arriba del lab (AWS Budgets, con hasta 8 h de retraso) | Guía del educador |
| IAM | **No se pueden crear roles** (`iam:CreateRole` denegado). `iam:PassRole` solo funciona sobre `LabRole`, que confían Lambda, ECS, EC2, Scheduler, API Gateway, RDS y otros | Simulación y lectura de la política de confianza |
| RDS for PostgreSQL | Versiones hasta la **18.6**. Se permite `db.t4g.micro` y `small`; sin Multi-AZ, sin Enhanced Monitoring y con hasta 100 GB gp2 | Lectura, simulación con contexto y documento de 2021 |
| pgvector en RDS 18 | 0.8.1, según el anuncio de AWS. **No se verificó en una instancia** | [Anuncio de RDS 18](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-rds-postgresql-major-version-18) |
| Lambda | Permitida, con 1 000 ejecuciones concurrentes por cuenta | Lectura (`get-account-settings`) |
| Function URL pública con streaming | **Funciona.** Node 22.23.2, 200 desde Lima en ~0,4 s en caliente y 0,64 s el primer request. Una cookie `Secure; HttpOnly` llegó intacta. Se recibieron **8 MB en streaming en 2,0 s** | Prueba real |
| Permisos de la Function URL | Hacen falta **dos**: `lambda:InvokeFunctionUrl` y `lambda:InvokeFunction`. Con solo el primero, la URL responde 403 | Prueba real |
| API Gateway, ECS, ELB, EC2, Beanstalk, Amplify, EventBridge y Scheduler | Permitidos | Simulación |
| S3, CloudFormation, SSM Parameter Store, Secrets Manager, KMS y ACM | Permitidos | Simulación |
| **CloudFront** | **Denegado.** Ninguna regla de la política lo permite | Simulación y lectura |
| **Bedrock** | **Denegado,** en las dos regiones | Lectura y simulación |
| **App Runner** | **Denegado** | Lectura |
| Pricing API | Denegada: los costos de la sección 6 son de lista y no se consultaron | Lectura |

**La cuenta no está vacía.** Tiene recursos del curso INF384: la función `inf384-lab3`, un repositorio de ECR y el bucket `inf384-tfstate-*`. El crédito es uno solo para los dos cursos, y esos recursos **no se tocan**. Los nombres de este proyecto llevan el prefijo `matp-`.

## 3. Mapeo pieza por pieza

| Pieza | Gratuita | AWS | Por qué cambia o se mantiene |
|---|---|---|---|
| SPA | Estáticos en Vercel, mismo proyecto que la API (D-13) | Estáticos dentro del paquete de la Lambda, que Hono sirve en `/` | Sin CloudFront no hay CDN delante de S3. Servirlos desde la Lambda mantiene un solo origen y la cookie de primera parte |
| API | Vercel Functions (Fluid) | Lambda con Function URL y streaming (D-19) | Vercel Functions también es serverless: se conservan las mismas reglas de código |
| BD | Neon Free | RDS for PostgreSQL 18, `db.t4g.micro`, acceso público con TLS (D-20) | La Lambda no tiene IP fija, y la Function URL no hace streaming dentro de una VPC |
| Objetos | B2, privado y versionado | S3, privado (Block Public Access) y versionado (D-21) | La misma API S3 y la misma firma SigV4 |
| Lectura de fotos | El Worker de Cloudflare valida un token | URL prefirmada de lectura, de corta vida, que emite la API (D-21) | El Worker existía por el egress gratis de B2 hacia Cloudflare y por la CPU de Vercel. En AWS, la firma de S3 hace lo mismo que el token |
| Respaldo | GitHub Actions con `pg_dump` hacia B2 | Backups automáticos de RDS con recuperación a un punto en el tiempo, más el versionado de S3 (D-22) | El servicio gestionado lo trae sin una pieza más |
| Embeddings y LLM | Workers AI y Groq | Los mismos (D-25) | Bedrock está denegado |
| Infraestructura | Scripts por proveedor (`infra/` del lab) | Terraform (D-23) | Levantar y bajar todo con un comando en sesiones de 4 h |

## 4. Qué límites desaparecen y cuáles aparecen

| Límite | Gratuita | AWS | Efecto |
|---|---|---|---|
| Cuerpo del request | 4,5 MB (Vercel) | 6 MB (Lambda) | Sigue sin pasar ningún archivo por la API: se sube con URL prefirmada |
| Respuesta | 4,5 MB, salvo streaming | 6 MB con buffer; **200 MB en streaming, a 2 MB/s pasados los primeros 6 MB** ([AWS](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)) | Las exportaciones siguen en streaming. El CSV de 20 000 piezas (5,2 MB, informe 5.4) cabe en la parte rápida |
| Duración del request | 300 s | Hasta 900 s (el *timeout* de la función) | La importación sigue en bloques con lease y retoma: el request puede morir igual |
| CPU | 4 h de CPU activa al mes | Proporcional a la memoria: con 1 769 MB, 1 vCPU. Se paga por GB-s, no hay cuota | Desaparece la presión de la CPU activa. Se mantiene la carga diferida por el arranque en frío |
| Almacenamiento de la BD | 1 GB (Neon) | El disco que se asigne (≤ 100 GB en el lab) | Desaparece la presión de purgar por espacio. Se purga igual por higiene |
| Escala a cero de la BD | Neon se duerme a los 5 min | RDS siempre encendida, salvo que se detenga | No hay frío de BD, pero sí costo por hora (sección 6) |
| Egress de fotos | Gratis de B2 hacia Cloudflare | S3 cobra el egress a internet | Con el volumen de un prototipo, es despreciable |
| Sesión del entorno | No existe | 4 h. Las credenciales cambian en cada sesión | Condiciona el CI/CD (sección 7) |

## 5. Restricciones que AWS le impone al código

Se suman a las de la tabla 6.4 del informe, que siguen vigentes porque el destino es Vercel.

| Restricción | Consecuencia en la implementación |
|---|---|
| La Lambda se congela al responder | Nada se ejecuta después de responder. Es la misma regla que en Vercel |
| Entrada propia de Lambda | `streamHandle(app)` de `hono/aws-lambda`. La app es la misma (D-24) |
| La SPA la sirve la Lambda | Los estáticos (`web/dist`) van en el zip. Hono los sirve con `Cache-Control` inmutable para los archivos con hash, y reescribe a `index.html` las rutas del cliente |
| El origen es `*.lambda-url.us-east-1.on.aws` | BetterAuth usa esa URL como `baseURL`, y el CORS del bucket permite solo ese origen |
| IP del cliente | Viene en `x-forwarded-for` (verificado). El rate limit del login la toma de ahí |
| RDS pública | Conexión con `sslmode=verify-full` y el CA bundle de RDS. El pool es chico (1 a 3 por instancia), porque cada instancia de Lambda abre las suyas |
| URL prefirmada de lectura | Corta vida, una por objeto, emitida después de autorizar la pieza. Las firma `LabRole`, con credenciales temporales: la URL vence en el plazo que se pida o cuando venzan esas credenciales, lo que pase primero |
| Secretos | En SSM Parameter Store (`SecureString`), y la Lambda los lee al arrancar. Nunca van en el estado de Terraform ni en el repo |
| Tareas periódicas | Si hacen falta (el barrido de lotes huérfanos o la conciliación de objetos), las dispara EventBridge Scheduler, que puede usar `LabRole`. Nunca un timer en el proceso |

## 6. Costos estimados

Son **precios de lista aproximados de `us-east-1`, no medidos.** La Pricing API está denegada en el lab, así que se confirman con el panel de gasto del lab después de la primera semana.

| Recurso | Precio aproximado | Al mes |
|---|---|---|
| RDS `db.t4g.micro` Single-AZ | ~0,016 USD/h | ~12 USD encendida todo el mes; menos si se detiene fuera de las demos |
| Disco de RDS, 20 GB gp2 | ~0,115 USD/GB-mes | ~2,3 USD |
| IPv4 pública de la RDS | ~0,005 USD/h | ~3,6 USD |
| Lambda | Por GB-s y requests | Céntimos con el uso de un prototipo |
| S3 | ~0,023 USD/GB-mes | Céntimos, más el egress de las fotos |
| SSM Parameter Store (estándar) | Gratis | 0 |

**Riesgo:** la RDS es lo único que cobra mientras nadie la usa. *End Lab* no la detiene (la guía solo lo dice de los EC2). Si se detiene a mano, **AWS la vuelve a arrancar a los 7 días.**

## 7. Cómo condiciona el CI/CD (se diseña después)

- **Las credenciales son temporales** (con session token) y cambian en cada sesión del lab. No se pueden crear usuarios de IAM ni proveedores OIDC.

  Así que un workflow de GitHub no puede desplegar con claves fijas. Por ahora se despliega **desde la máquina de un integrante**, con `terraform apply` y las credenciales de la sesión en `~/.aws/credentials`.
- **El estado de Terraform** va en un bucket S3 propio del proyecto, con bloqueo nativo de S3. Si se pierde la cuenta, se pierde todo, y para un prototipo es aceptable.
- **Si más adelante se quiere CI:** habría que cargar las credenciales de la sesión como secretos del repo cada vez que se abre el lab. Se decide junto con el CI/CD del producto.

## 8. Lo que no se probó

- pgvector 0.8.1 instalado en una instancia de RDS 18 real (`CREATE EXTENSION vector`).
- La app completa en Lambda: el arranque en frío con BetterAuth y `pdfkit`, el parseo en `worker_threads` y el `COPY` hacia RDS.
- La latencia de las consultas de Lambda a una RDS pública. Las dos están en `us-east-1`, así que debería ser menor que la de Vercel a Neon, pero no se midió.
- `aws_lambda_permission` de Terraform para el segundo permiso de la Function URL (`InvokeFunction`). El AWS CLI 2.31.11 no tiene la opción que lo limita a la URL, así que la prueba lo concedió sin condición.
- La restauración a un punto en el tiempo de RDS: es el criterio de RNF-14 y se documenta antes de la entrega.
