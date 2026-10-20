# Decisiones de la arquitectura AWS académica

Registro de las decisiones de plataforma del **prototipo del curso** en AWS Academy Learner Lab, desde el 2026-10-19. Las restricciones y la evidencia que las justifican están en [`plataforma.md`](plataforma.md).

- Lo que vale para las dos arquitecturas (lo lógico, el stack, el código y la existencia de esta arquitectura, D-18) está en [`../decisiones.md`](../decisiones.md). El formato es el mismo.
- Lo propio de la gratuita está en [`../gratuita/decisiones.md`](../gratuita/decisiones.md).

**La próxima es A-07.** Hasta el 2026-10-20 estas decisiones se llamaban D-19 a D-23 y D-25; la tabla de equivalencias está en [`../decisiones.md`](../decisiones.md#ids-renumerados-el-2026-10-20).

## Índice

| ID | Antes | Tema | Estado |
|---|---|---|---|
| [A-01](#a-01-runtime-lambda-con-function-url-cerrada-2026-10-19) | D-19 | Runtime de la API y de la SPA | Cerrada |
| [A-02](#a-02-base-de-datos-rds-for-postgresql-pública-con-tls-cerrada-2026-10-19) | D-20 | Base de datos y su red | Cerrada |
| [A-03](#a-03-objetos-s3-privado-y-fotos-por-url-prefirmada-cerrada-2026-10-19) | D-21 | Objetos y lectura de fotos | Cerrada |
| [A-04](#a-04-respaldo-backups-de-rds-y-versionado-de-s3-cerrada-2026-10-19) | D-22 | Respaldo | Cerrada |
| [A-05](#a-05-infraestructura-como-código-terraform-cerrada-2026-10-19) | D-23 | Infraestructura como código | Cerrada |
| [A-06](#a-06-ia-los-mismos-proveedores-externos-cerrada-2026-10-19) | D-25 | Embeddings y LLM | Cerrada |

## Decisiones

### A-01: Runtime: Lambda con Function URL (cerrada, 2026-10-19)

- **Contexto:** la API y la SPA deben compartir el origen, para que la cookie de sesión sea de primera parte (D-13), y el tráfico va por HTTPS (RNF-07). Sin dominio propio, no hay certificado de ACM. El destino propuesto es serverless (Vercel), así que el código ya sigue esas reglas (informe, tabla 6.4). Toca RNF-04, RNF-05 y RNF-07.
- **Decisión:** una función Lambda (Node 22, arm64) con **Function URL** en modo `RESPONSE_STREAM` y `AuthType NONE`, porque la autenticación es de BetterAuth. Sirve la API en `/api/*` y los estáticos de la SPA en `/`, con el rol `LabRole`. **Decidió el arquitecto**, entre esta opción y EC2.
- **Alternativas:**
  - **EC2 con Caddy y certificado por IP de Let's Encrypt** (6 días; disponible desde el 2026-01-15). Es un servidor como un VPS y deja la BD privada sin NAT. Pero:
    - no hace cumplir las reglas de serverless: el código que funciona en el EC2 puede fallar en Vercel;
    - hay que operar el SO y el proxy;
    - la URL es una IP;
    - *End Lab* lo detiene.
  - **ECS Fargate, Elastic Beanstalk o EC2 detrás de un ALB:** el ALB necesita un certificado de ACM para servir HTTPS, y eso pide un dominio. Además, el ALB cobra aunque esté ocioso.
  - **API Gateway delante de la Lambda:** corta el request a unos 29 s y la HTTP API no hace streaming. La Function URL llega hasta 900 s y hace streaming.
  - **S3 con CloudFront para la SPA:** CloudFront está **denegado** en el lab.
  - **Amplify Hosting con un rewrite hacia la Function URL:** se permite, pero es otra pieza más que desplegar sin ninguna ganancia para 10 usuarios.
  - **App Runner:** denegado.
- **Consecuencias:**
  - **evidencia** (2026-10-19, prototipo completo; [`plataforma.md`](plataforma.md), sección 6):
    - p95 de 134 a 194 ms en las cuatro búsquedas;
    - peor caso de 2,7 s con una instancia nueva;
    - exportación en streaming de 5,2 MB en 0,8 s;
    - RNF-19 pasa con el proceso muerto a mitad de un bloque;
  - **la entrada marca `callbackWaitsForEmptyEventLoop = false`.** Con streaming, la invocación esperaba a que el pool de `pg` cerrara sus conexiones (~30 s), y Lambda creaba una instancia nueva por request: by-code tenía un p95 de 2,5 s y hubo 25 arranques en frío en 426 invocaciones. Con el arreglo: 134 ms y 1 arranque en 444;
  - el adaptador es `@hono/aws-lambda` (`hono/aws-lambda` está marcado como obsoleto);
  - la SPA se sirve desde memoria, con gzip y caché inmutable en los archivos con hash;
  - la URL pública necesita los permisos `InvokeFunctionUrl` **e** `InvokeFunction`, este último con la condición `lambda:InvokedViaFunctionUrl`;
  - la app gana una entrada para Lambda (D-24), y en el C4 la API se despliega en `aws.us-east-1.lambda`.
- **Se reabre si:** el lab habilita CloudFront (la SPA podría ir en S3), el proyecto consigue un dominio, o el arranque en frío con BetterAuth incumple RNF-04 (3 s, D-27).

### A-02: Base de datos: RDS for PostgreSQL pública con TLS (cerrada, 2026-10-19)

- **Contexto:** la Lambda va fuera de la VPC por dos razones: no tiene IP fija, y la Function URL no hace streaming dentro de una VPC ([AWS](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)). Además, necesita salir a internet para llegar a Workers AI y a Groq. Toca RNF-07, RNF-12 y RNF-14.
- **Decisión:** RDS for PostgreSQL **18** en **`db.t4g.small`** (2 GB), Single-AZ, con disco gp2 y **acceso público**. El TLS es obligatorio (`rds.force_ssl`) y el cliente se conecta con `verify-full` y el CA de RDS. La contraseña es fuerte y vive en SSM. El security group abre el 5432, porque la Lambda no tiene IP fija. Es la misma exposición que tiene Neon en la arquitectura gratuita. **Decidió el arquitecto.**
- **Alternativas:**
  - **Lambda en la VPC, con la RDS privada y sin NAT:** no sube el costo, pero se pierde la IA externa y el streaming de la Function URL, y las migraciones necesitan un bastión.
  - **Lambda en la VPC con NAT Gateway:** ~33 USD/mes, una parte grande del crédito del lab, y tampoco hace streaming por la Function URL.
  - **Aurora Serverless v2 con pausa automática:** se parece a Neon, pero reanudar tarda del orden de segundos, y eso complica RNF-04. Además cuesta más por hora activa.
  - **PostgreSQL dentro de un EC2:** se cae con A-01.
  - **`db.t4g.micro` (1 GB):** se midió el 2026-10-19. Con 10 usuarios buscando durante una importación de 4 380 filas, la memoria libre bajó a ~100 MB, el swap subió a 185 MB y el p95 llegó a ~10 s, con un 5xx: incumple RNF-05. Con `small`, la misma prueba da un p95 de ≤ 173 ms. Se eligió por descarte.
- **Consecuencias:**
  - **verificado:** PostgreSQL 18.6 con pgvector 0.8.2; las migraciones corren desde la laptop con `verify-full`, y una conexión sin TLS se rechaza;
  - cuesta ~0,032 USD/h encendida, más ~3,6 USD/mes de IPv4 pública;
  - *End Lab* no detiene la RDS, así que hay que detenerla a mano fuera de las demos, y AWS la vuelve a arrancar a los 7 días;
  - en el C4, la BD se despliega en `aws.us-east-1.rds`.
- **Se reabre si:** el curso exige una red privada para la BD, o aparece un acceso no autorizado en los logs de RDS.

### A-03: Objetos: S3 privado y fotos por URL prefirmada (cerrada, 2026-10-19)

- **Contexto:** RF-50 y RNF-12 piden que las imágenes nunca sean públicas. En la arquitectura gratuita las sirve un Worker de Cloudflare, que existe por el egress gratis de B2 hacia Cloudflare y por los límites de CPU y de cuerpo de Vercel (informe 5.5). En AWS no hay CloudFront para firmar las lecturas en el borde. Toca RF-10, RF-11, RNF-08, RNF-12 y RNF-13.
- **Decisión:** un bucket S3 de medios, con Block Public Access, versionado, cifrado SSE-S3 y estas reglas de ciclo de vida: el prefijo `imports/` se borra a los 7 días, y las versiones no actuales, a los 90.
  - **Subida:** con URL prefirmada de PUT que firma el tipo y el tamaño, como en la gratuita.
  - **Lectura:** la API autoriza la pieza y devuelve una **URL prefirmada de GET de corta vida** por objeto. **El Worker de medios no existe en AWS.**
- **Alternativas:**
  - **CloudFront con URLs o cookies firmadas:** denegado.
  - **Mantener el Worker de Cloudflare contra S3:** pagaría el egress de S3 y sumaría otro proveedor sin ganar nada.
  - **Que la API haga de proxy de las fotos:** gasta tiempo de Lambda y choca con el límite de 6 MB de las respuestas sin streaming.
- **Consecuencias:**
  - la firma SigV4 de S3 cumple el papel del token: fija la clave, la vigencia y el método;
  - **verificado** (2026-10-19): 12 de 12 casos. Range e If-None-Match funcionan; se rechazan la firma alterada, la vigencia alterada, la clave de otra pieza, el acceso sin firma, la subida con otro tipo o tamaño, la pieza sin permiso, el CORS ajeno y la URL vencida. Las URL las firma `LabRole`, con credenciales temporales;
  - el bucket lleva una regla de CORS para el origen de la Function URL;
  - el modelo `aws-academico` no tiene `sistema.worker`; tiene la relación SPA → bucket «lee fotos con URL prefirmada» y la vista `fotos-por-url-prefirmada`;
  - el componente `adjuntos` emite una URL prefirmada por el adaptador de medios de AWS (D-24).
- **Se reabre si:** el lab habilita CloudFront, o el volumen de lecturas hace que importe el egress.

### A-04: Respaldo: backups de RDS y versionado de S3 (cerrada, 2026-10-19)

- **Contexto:** RNF-14 pide respaldar la BD y los archivos, y documentar una restauración. En la gratuita, un workflow de GitHub Actions corre `pg_dump` hacia B2, porque ningún runtime gratuito tiene cron (informe 5.7).
- **Decisión:**
  - **BD:** los **backups automáticos de RDS**, con retención de 7 días y recuperación a un punto en el tiempo, más un snapshot manual antes de cada demo o entrega.
  - **Archivos:** el versionado de S3 (A-03).
  - **Restauración:** `restore-db-instance-to-point-in-time` en una instancia nueva, y verificar conteos, FTS y columnas generadas.
- **Alternativas:** mantener `pg_dump` con un trabajo programado hacia un bucket de respaldos. Da un archivo portátil, pero suma una pieza que RDS ya cubre. En AWS no hay contenedor de tarea ni bucket de respaldos.
- **Consecuencias:**
  - el modelo `aws-academico` no tiene `sistema.respaldo` ni `sistema.respaldos`;
  - los respaldos quedan en la misma cuenta del lab, y si se pierde la cuenta, se pierden. Para un prototipo es aceptable;
  - **verificado** (2026-10-19): la recuperación a un punto en el tiempo en una instancia nueva estuvo disponible en 13,2 min, con los conteos idénticos al origen y la búsqueda de texto y la escritura en orden. Hay que repetirla y documentarla con la versión entregada.
- **Se reabre si:** el curso pide un respaldo fuera de la cuenta, o un volcado portátil para migrar los datos del prototipo a la arquitectura gratuita. En ese caso, `pg_dump` manual o programado.

### A-05: Infraestructura como código: Terraform (cerrada, 2026-10-19)

- **Contexto:** las sesiones del lab duran 4 h y la demo debe levantarse con poco esfuerzo humano. IAM no deja crear roles, y todo usa `LabRole`.
- **Decisión:** **Terraform**, con el proveedor `aws`. El estado va en un bucket S3 propio del proyecto, con bloqueo nativo, y las credenciales de la sesión se leen de `~/.aws/credentials`. **Decidió el arquitecto.** Un solo script (`levantar.sh`) arma el paquete, aplica Terraform, carga los secretos y corre las migraciones; `levantar.sh bajar` destruye todo.
- **Alternativas:**
  - **AWS SAM:** es CloudFormation con atajos para Lambda, sin archivo de estado, pero sirve solo para AWS.
  - **CDK:** su bootstrap crea roles de IAM, y eso está denegado (`iam:CreateRole`).
  - **CloudFormation a mano:** más verboso para empaquetar la Lambda.
- **Consecuencias:**
  - **una SCP del lab niega `s3:GetBucketObjectLockConfiguration`, que el recurso `aws_s3_bucket` lee siempre.** Por eso los dos buckets (medios y estado) se crean con la CLI, y Terraform gestiona su versionado, cifrado, ciclo de vida, CORS y bloqueo público;
  - `aws_lambda_permission` concede el segundo permiso de la URL con `invoked_via_function_url = true` (verificado);
  - los secretos no pasan por Terraform: un script los carga en SSM. La contraseña de la BD entra como argumento de solo escritura (`password_wo`) y no queda en el estado;
  - el CI/CD queda para después, porque las credenciales temporales impiden desplegar desde GitHub con claves fijas ([`plataforma.md`](plataforma.md), sección 8).
- **Se reabre si:** Terraform no puede expresar algún recurso que el lab exige.

### A-06: IA: los mismos proveedores externos (cerrada, 2026-10-19)

- **Contexto:** la búsqueda semántica y las funciones con LLM quedan fuera del núcleo y tienen que poder fallar sin afectarlo (RNF-16). Los embeddings son de Workers AI (D-02) y el LLM, de Groq.
- **Decisión:** Workers AI para los embeddings y Groq para el LLM, también en AWS. La Lambda sale a internet porque está fuera de la VPC (A-02).
- **Alternativas:**
  - **Bedrock:** denegado (`bedrock:ListFoundationModels` y `bedrock:InvokeModel`).
  - **Un endpoint de SageMaker:** cobra por hora encendido y gastaría el crédito.
  - **Un modelo dentro de la Lambda:** descartado por la decisión del grupo de no correr modelos en la API.
- **Consecuencias:**
  - el contexto C4 es el mismo que en la gratuita;
  - las claves van en SSM, como el resto de los secretos.
- **Se reabre si:** el lab habilita Bedrock.
