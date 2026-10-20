# Decisiones de arquitectura del producto

Registro de las decisiones del diseño del producto, desde el 2026-10-19.

Hay dos arquitecturas con un mismo diseño lógico:
- la **gratuita**, candidata a producción en el museo, sujeta a un piloto (D-26) ([`gratuita/`](gratuita/));
- la **AWS académica** (`aws-academico`), para el prototipo del curso en el Learner Lab ([`aws-academico/plataforma.md`](aws-academico/plataforma.md)).

Cada decisión dice a cuál aplica. Las que no dependen de la plataforma aplican a **ambas**.

Las decisiones del laboratorio ya están cerradas y no se reabren aquí: D-01 a D-14 (stack, proveedores, región, frontend, respaldo) y P-01 a P-07 (preguntas al arquitecto y a la institución). Están en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md), y su resumen, en la sección 6 de [`gratuita/informe-laboratorio.md`](gratuita/informe-laboratorio.md). Todas son de la arquitectura gratuita. Si una decisión nueva obliga a reabrir alguna, se anota aquí con la evidencia y la decide el arquitecto.

La numeración sigue la del lab: **la próxima es D-27**.

## Índice

| ID | Tema | Aplica a | Estado |
|---|---|---|---|
| [D-15](#d-15-framework-de-la-spa-react-con-vite-cerrada-2026-10-19) | Framework de la SPA | Ambas | Cerrada |
| [D-16](#d-16-componentes-de-la-api-por-responsabilidad-cerrada-2026-10-19) | Componentes de la API | Ambas | Cerrada |
| [D-17](#d-17-auditoría-escrita-por-la-aplicación-cerrada-2026-10-19) | Auditoría de cambios | Ambas | Cerrada |
| [D-18](#d-18-arquitectura-paralela-en-aws-para-el-prototipo-cerrada-2026-10-19) | Arquitectura AWS académica, en paralelo | AWS | Cerrada |
| [D-19](#d-19-runtime-en-aws-lambda-con-function-url-cerrada-2026-10-19) | Runtime de la API y de la SPA | AWS | Cerrada |
| [D-20](#d-20-base-de-datos-en-aws-rds-for-postgresql-pública-con-tls-cerrada-2026-10-19) | Base de datos y su red | AWS | Cerrada |
| [D-21](#d-21-objetos-en-aws-s3-privado-y-fotos-por-url-prefirmada-cerrada-2026-10-19) | Objetos y lectura de fotos | AWS | Cerrada |
| [D-22](#d-22-respaldo-en-aws-backups-de-rds-y-versionado-de-s3-cerrada-2026-10-19) | Respaldo | AWS | Cerrada |
| [D-23](#d-23-infraestructura-como-código-en-aws-terraform-cerrada-2026-10-19) | Infraestructura como código | AWS | Cerrada |
| [D-24](#d-24-un-solo-código-con-una-entrada-por-plataforma-cerrada-2026-10-19) | Un código para las dos arquitecturas | Ambas | Cerrada |
| [D-25](#d-25-ia-en-aws-los-mismos-proveedores-externos-cerrada-2026-10-19) | Embeddings y LLM | AWS | Cerrada |
| [D-26](#d-26-la-gratuita-es-candidata-a-producción-sujeta-a-un-piloto-cerrada-2026-10-20) | Estado de la arquitectura gratuita | Gratuita | Cerrada |

## Formato

Cada decisión lleva su propia sección:

```markdown
### D-xx: Título (estado, fecha)

- **Aplica a:** ambas, gratuita o AWS.
- **Contexto:** qué la obliga y qué requisitos toca (RF/RNF).
- **Decisión:** lo elegido, en una o dos líneas.
- **Alternativas:** lo descartado y por qué.
- **Consecuencias:** qué cambia en el modelo C4 o en el código.
- **Se reabre si:** una condición medible.
```

Estados: *propuesta*, *cerrada* (con el visto bueno del arquitecto), *reemplazada por D-yy*.

## Decisiones

### D-15: Framework de la SPA: React con Vite (cerrada, 2026-10-19)

- **Aplica a:** ambas. En AWS, el `dist/` va dentro del paquete de la Lambda (D-19).
- **Contexto:** D-13 fija que la SPA es estática y va en el mismo proyecto y origen que la API, sin un proceso propio. Faltaba elegir con qué se construye. Toca RNF-01, RNF-02 y RNF-03.
- **Decisión:** React con Vite y TypeScript, compilado a estáticos (`dist/`) que se copian a `.vercel/output/static` en el mismo empaquetado de la API.
- **Alternativas:** Next.js con `output: 'export'`. Se descarta por tres motivos:
  - el export estático exige conocer las rutas dinámicas al compilar (`generateStaticParams`), y la ficha de cada pieza (`/piezas/:id`, hasta 20 000 y cambiantes) no se puede pre-generar;
  - deshabilita lo que justifica usar Next: SSR, middleware, route handlers, la optimización de imágenes por defecto y las server actions;
  - la API ya usa un empaquetado propio con la Build Output API, porque la detección de framework de Vercel no sirve con este repo (informe 5.1). El `dist/` de Vite se copia sin integración especial, y en el plan B lo sirve Hono con `serveStatic`.
- **Consecuencias:** en el modelo C4, la SPA pasa a "React, Vite, TypeScript", con el código en `web/`. Todo el enrutamiento es del cliente, y Vercel reescribe las rutas que no son `/api/*` ni un archivo hacia `index.html`.
- **Se reabre si:** hace falta renderizar en el servidor (por ejemplo, páginas públicas indexables), lo que contradiría D-13.

### D-16: Componentes de la API por responsabilidad (cerrada, 2026-10-19)

- **Aplica a:** ambas.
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

- **Aplica a:** ambas.
- **Contexto:** RNF-11 pide registrar, en cada operación crítica, usuario, fecha y hora, registro, operación, valor anterior y valor nuevo, sin que los usuarios funcionales puedan editarlo. RNF-10 pide que toda edición o carga sea trazable.
- **Decisión:** cada componente que escribe llama a `auditoria` dentro de su misma transacción, como en el lab. La importación agrupa sus registros por lote (`batch_id`).
- **Alternativas:** triggers por sentencia con tablas de transición en la BD. Capturan todo cambio sin depender de que el código se acuerde, pero ponen lógica en la BD (con funciones de esquema calificado para no romper `pg_restore`, informe 5.2) y suman filas en cada carga, sin medir. Decidió el arquitecto.
- **Consecuencias:** seis flechas hacia `auditoria` en el C4 (acceso, configuración, vocabularios, piezas, adjuntos e importación). **Riesgo que hay que cubrir en el código:** una ruta nueva que escriba sin auditar incumple RNF-11 en silencio. Conviene una prueba que recorra las operaciones de escritura y verifique que cada una deja su registro. En el lab, `audit_log` ocupó 41 MB con la carga inicial, de 1 GB de Neon (informe 5.2).
- **Se reabre si:** aparece un cambio sin auditar en las pruebas o en producción, o si `audit_log` amenaza la cuota de 1 GB de Neon.

### D-18: Arquitectura paralela en AWS para el prototipo (cerrada, 2026-10-19)

- **Aplica a:** AWS.
- **Contexto:** el curso pide un prototipo desplegado y entrega cuentas de AWS Academy Learner Lab. El prototipo no tiene que vivir para siempre. El destino propuesto para el museo sigue siendo la arquitectura gratuita, que está diseñada para costo cero (candidata a producción, D-26). Las restricciones del lab se verificaron el 2026-10-19 ([`aws-academico/plataforma.md`](aws-academico/plataforma.md), sección 2).
- **Decisión:** una segunda arquitectura, solo para el prototipo, en `us-east-1`. Mantiene todo lo lógico (contexto, componentes, flujos, stack) y cambia solo la plataforma: el runtime, la BD, los objetos, el respaldo y la infraestructura. Se llama **AWS académica** (`aws-academico`) porque existe para cumplir el fin académico del curso. Cada arquitectura tiene **su propio modelo C4** (`gratuita/c4` y `aws-academico/c4`); el contexto, los componentes y la importación se repiten a propósito y se cambian juntos. Lo decidió el arquitecto.
- **Alternativas:**
  - **`us-west-2`:** también se permite, pero `us-east-1` es la misma región que la gratuita (D-06) y la que tiene el par de claves `vockey`.
  - **Un solo proyecto LikeC4 con tags por arquitectura:** evitaba repetir el contexto y los componentes, pero obligaba a filtrar cada vista por tag y mezclaba las dos arquitecturas en cada archivo. Se probó el 2026-10-19 y el arquitecto prefirió dos modelos.
- **Consecuencias:**
  - la documentación se separa en `gratuita/` y `aws-academico/`, cada una con su `c4/`;
  - un cambio lógico (persona, componente, dependencia) se hace en los dos modelos en el mismo commit (guía en `AGENTS.md`);
  - los recursos del proyecto llevan el prefijo `matp-`, porque la cuenta del lab tiene recursos de otro curso (INF384) y el crédito es compartido.
- **Se reabre si:** el curso exige que el prototipo sea la arquitectura de producción, o si el museo termina desplegando en AWS.

### D-19: Runtime en AWS: Lambda con Function URL (cerrada, 2026-10-19)

- **Aplica a:** AWS.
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
  - **evidencia** (2026-10-19, prototipo completo; [`aws-academico/plataforma.md`](aws-academico/plataforma.md), sección 6):
    - p95 de 134 a 194 ms en las cuatro búsquedas;
    - peor caso de 2,7 s con una instancia nueva;
    - exportación en streaming de 5,2 MB en 0,8 s;
    - RNF-19 pasa con el proceso muerto a mitad de un bloque;
  - **la entrada marca `callbackWaitsForEmptyEventLoop = false`.** Con streaming, la invocación esperaba a que el pool de `pg` cerrara sus conexiones (~30 s), y Lambda creaba una instancia nueva por request: by-code tenía un p95 de 2,5 s y hubo 25 arranques en frío en 426 invocaciones. Con el arreglo: 134 ms y 1 arranque en 444;
  - el adaptador es `@hono/aws-lambda` (`hono/aws-lambda` está marcado como obsoleto);
  - la SPA se sirve desde memoria, con gzip y caché inmutable en los archivos con hash;
  - la URL pública necesita los permisos `InvokeFunctionUrl` **e** `InvokeFunction`, este último con la condición `lambda:InvokedViaFunctionUrl`;
  - la app gana una entrada para Lambda (D-24), y en el C4 la API se despliega en `aws.us-east-1.lambda`.
- **Se reabre si:** el lab habilita CloudFront (la SPA podría ir en S3), el proyecto consigue un dominio, o el arranque en frío con BetterAuth incumple RNF-04 (5 s).

### D-20: Base de datos en AWS: RDS for PostgreSQL pública con TLS (cerrada, 2026-10-19)

- **Aplica a:** AWS.
- **Contexto:** la Lambda va fuera de la VPC por dos razones: no tiene IP fija, y la Function URL no hace streaming dentro de una VPC ([AWS](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)). Además, necesita salir a internet para llegar a Workers AI y a Groq. Toca RNF-07, RNF-12 y RNF-14.
- **Decisión:** RDS for PostgreSQL **18** en **`db.t4g.small`** (2 GB), Single-AZ, con disco gp2 y **acceso público**. El TLS es obligatorio (`rds.force_ssl`) y el cliente se conecta con `verify-full` y el CA de RDS. La contraseña es fuerte y vive en SSM. El security group abre el 5432, porque la Lambda no tiene IP fija. Es la misma exposición que tiene Neon en la arquitectura gratuita. **Decidió el arquitecto.**
- **Alternativas:**
  - **Lambda en la VPC, con la RDS privada y sin NAT:** no sube el costo, pero se pierde la IA externa y el streaming de la Function URL, y las migraciones necesitan un bastión.
  - **Lambda en la VPC con NAT Gateway:** ~33 USD/mes, una parte grande del crédito del lab, y tampoco hace streaming por la Function URL.
  - **Aurora Serverless v2 con pausa automática:** se parece a Neon, pero reanudar tarda del orden de segundos, y eso complica RNF-04. Además cuesta más por hora activa.
  - **PostgreSQL dentro de un EC2:** se cae con D-19.
  - **`db.t4g.micro` (1 GB):** se midió el 2026-10-19. Con 10 usuarios buscando durante una importación de 4 380 filas, la memoria libre bajó a ~100 MB, el swap subió a 185 MB y el p95 llegó a ~10 s, con un 5xx: incumple RNF-05. Con `small`, la misma prueba da un p95 de ≤ 173 ms. Se eligió por descarte.
- **Consecuencias:**
  - **verificado:** PostgreSQL 18.6 con pgvector 0.8.2; las migraciones corren desde la laptop con `verify-full`, y una conexión sin TLS se rechaza;
  - cuesta ~0,032 USD/h encendida, más ~3,6 USD/mes de IPv4 pública;
  - *End Lab* no detiene la RDS, así que hay que detenerla a mano fuera de las demos, y AWS la vuelve a arrancar a los 7 días;
  - en el C4, la BD se despliega en `aws.us-east-1.rds`.
- **Se reabre si:** el curso exige una red privada para la BD, o aparece un acceso no autorizado en los logs de RDS.

### D-21: Objetos en AWS: S3 privado y fotos por URL prefirmada (cerrada, 2026-10-19)

- **Aplica a:** AWS.
- **Contexto:** RF-50 y RNF-12 piden que las imágenes nunca sean públicas. En la arquitectura gratuita las sirve un Worker de Cloudflare, que existe por el egress gratis de B2 hacia Cloudflare y por los límites de CPU y de cuerpo de Vercel (informe 5.5). En AWS no hay CloudFront para firmar las lecturas en el borde. Toca RF-10, RF-11, RNF-08, RNF-12 y RNF-13.
- **Decisión:** un bucket S3 de medios, con Block Public Access, versionado, cifrado SSE-S3 y estas reglas de ciclo de vida: el prefijo `imports/` se borra a los 7 días, y las versiones no actuales, a los 90.
  - **Subida:** igual que en la gratuita, con URL prefirmada de PUT que firma el tipo y el tamaño.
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
  - el componente `adjuntos` emite un token o una URL según la arquitectura (D-24).
- **Se reabre si:** el lab habilita CloudFront, o el volumen de lecturas hace que importe el egress.

### D-22: Respaldo en AWS: backups de RDS y versionado de S3 (cerrada, 2026-10-19)

- **Aplica a:** AWS.
- **Contexto:** RNF-14 pide respaldar la BD y los archivos, y documentar una restauración. En la gratuita, un workflow de GitHub Actions corre `pg_dump` hacia B2, porque ningún runtime gratuito tiene cron (informe 5.7).
- **Decisión:**
  - **BD:** los **backups automáticos de RDS**, con retención de 7 días y recuperación a un punto en el tiempo, más un snapshot manual antes de cada demo o entrega.
  - **Archivos:** el versionado de S3 (D-21).
  - **Restauración:** `restore-db-instance-to-point-in-time` en una instancia nueva, y verificar conteos, FTS y columnas generadas.
- **Alternativas:** mantener `pg_dump` con un trabajo programado hacia un bucket de respaldos. Da un archivo portátil, pero suma una pieza que RDS ya cubre. En AWS no hay contenedor de tarea ni bucket de respaldos.
- **Consecuencias:**
  - el modelo `aws-academico` no tiene `sistema.respaldo` ni `sistema.respaldos`;
  - los respaldos quedan en la misma cuenta del lab, y si se pierde la cuenta, se pierden. Para un prototipo es aceptable;
  - **verificado** (2026-10-19): la recuperación a un punto en el tiempo en una instancia nueva estuvo disponible en 13,2 min, con los conteos idénticos al origen y la búsqueda de texto y la escritura en orden. Hay que repetirla y documentarla con la versión entregada.
- **Se reabre si:** el curso pide un respaldo fuera de la cuenta, o un volcado portátil para migrar los datos del prototipo a la arquitectura gratuita. En ese caso, `pg_dump` manual o programado.

### D-23: Infraestructura como código en AWS: Terraform (cerrada, 2026-10-19)

- **Aplica a:** AWS.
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
  - el CI/CD queda para después, porque las credenciales temporales impiden desplegar desde GitHub con claves fijas ([`aws-academico/plataforma.md`](aws-academico/plataforma.md), sección 8).
- **Se reabre si:** Terraform no puede expresar algún recurso que el lab exige, o el equipo adopta otra herramienta para la arquitectura gratuita.

### D-24: Un solo código, con una entrada por plataforma (cerrada, 2026-10-19)

- **Aplica a:** ambas.
- **Contexto:** el destino es la arquitectura gratuita y el prototipo corre en AWS. El lab ya empaquetó la misma app como función de Vercel y como proceso para Render (informe 5.1).
- **Decisión:** una sola app de Hono con estos puntos de entrada:
  - `vercel.ts`: función de Vercel;
  - `lambda.ts`: `streamHandle` de `hono/aws-lambda`;
  - `node.ts`: proceso de Node, para el desarrollo local y el plan B en Render.

  Las diferencias entran por configuración y por dos adaptadores:
  - el de **acceso a medios** (token del Worker o URL prefirmada de lectura);
  - el de **estáticos** (los sirve la plataforma o los sirve Hono).

  S3 y B2 usan la misma API y la misma firma. **Decidió el arquitecto.**
- **Alternativas:** código solo para AWS. Hay menos que mantener, pero llevar el sistema al museo obligaría a rehacer los medios, el empaquetado y el respaldo.
- **Consecuencias:**
  - las reglas de serverless (tabla 6.4 del informe) valen en las dos;
  - el prototipo en Lambda las hace cumplir antes de llegar a Vercel;
  - toda prueba de medios corre contra los dos adaptadores.
- **Se reabre si:** una plataforma obliga a divergir en la lógica de negocio, no solo en la entrada o en los adaptadores.

### D-25: IA en AWS: los mismos proveedores externos (cerrada, 2026-10-19)

- **Aplica a:** AWS.
- **Contexto:** la búsqueda semántica y las funciones con LLM quedan fuera del núcleo y tienen que poder fallar sin afectarlo (RNF-16). En la gratuita usan Workers AI y Groq (D-02).
- **Decisión:** Workers AI para los embeddings y Groq para el LLM, también en AWS. La Lambda sale a internet porque está fuera de la VPC (D-20).
- **Alternativas:**
  - **Bedrock:** denegado (`bedrock:ListFoundationModels` y `bedrock:InvokeModel`).
  - **Un endpoint de SageMaker:** cobra por hora encendido y gastaría el crédito.
  - **Un modelo dentro de la Lambda:** descartado por la decisión del grupo de no correr modelos en la API.
- **Consecuencias:**
  - el contexto C4 no cambia entre arquitecturas;
  - las claves van en SSM, como el resto de los secretos.
- **Se reabre si:** el lab habilita Bedrock.

### D-26: La gratuita es candidata a producción, sujeta a un piloto (cerrada, 2026-10-20)

- **Aplica a:** gratuita.
- **Contexto:** hasta ahora los documentos la llamaban «la de producción». Pero:
  - depende de cinco proveedores gratuitos sin garantías de servicio;
  - el museo no tiene personal de TI y nadie tiene asignada la operación después del curso;
  - varias piezas no se probaron en la nube (Worker, respaldo por Actions, sesión, restauración de fotos);
  - el museo todavía no conoce ni aceptó sus riesgos.

  Por otro lado, el curso trabaja con la AWS académica (D-18), que caduca con el Learner Lab.
- **Decisión:** la gratuita es la **candidata a producción**. Se le presenta al museo como una alternativa viable con riesgos, y su adopción depende de un piloto que el museo acepte conociendo sus limitaciones. La evaluación, los riesgos y las condiciones de adopción están en [`gratuita/evaluacion-viabilidad.md`](gratuita/evaluacion-viabilidad.md). La validación (prueba técnica y piloto) queda **solo propuesta**: el equipo no se compromete a ejecutarla durante el curso. **Decidió el arquitecto.**
- **Alternativas:**
  - **Seguir llamándola producción:** sugiere una madurez operativa que no está demostrada.
  - **Tratarla como una prueba de concepto:** se queda corta, porque además hay que evaluar los riesgos para una institución real.
- **Consecuencias:**
  - el diseño no cambia: el C4, las decisiones D-01 a D-25 y la guía de transición siguen vigentes;
  - los documentos dicen «candidata a producción». El informe del lab no se edita porque está congelado, y donde dice «producción» se lee como el destino propuesto;
  - si se hace la validación, sus resultados van en un documento aparte.
- **Se reabre si:** el museo acepta y el piloto cumple las condiciones de adopción (pasa a producción), o el museo no acepta (se evalúa otra infraestructura, sin diseñarla antes).
