# CI/CD y despliegue

El prototipo del curso corre en AWS Academy Learner Lab: una Lambda con Function URL que sirve la SPA y la API, una RDS PostgreSQL 18 y un bucket S3. Esta guía explica el pipeline, cómo se despliega y qué hacer si falla. El porqué está en A-07, A-08 y A-09 (`docs/architecture/aws-academico/decisiones.md`).

**Los desarrolladores no necesitan AWS:** todo se desarrolla y se prueba en local ([`docs/desarrollo/local.md`](docs/desarrollo/local.md)). Despliega solo el arquitecto. Si quieres ver tu cambio en el prototipo, avisa por el grupo.

## La idea

El lab tiene dos rarezas que mandan sobre todo lo demás:
- **sus credenciales vencen a las 4 h** y cambian en cada sesión;
- **no deja crear usuarios ni roles de IAM**, así que GitHub no puede tener una llave fija.

Por eso se trabaja con **entrega continua** (A-07): el código en `dev` siempre está listo para desplegarse, y desplegar es una decisión del arquitecto, que la toma con un solo gesto, el merge hacia `main`.

```
feature/* ──PR──▶ dev ──PR de release (merge del arquitecto)──▶ main ──▶ CD ──▶ desplegar.sh ──▶ AWS
             CI corre aquí                                       CI corre en el PR
```

## Los workflows

| Workflow | Cuándo corre | Qué hace | Usa AWS |
|---|---|---|---|
| **CI** (`.github/workflows/ci.yml`) | En cada PR hacia `dev` o `main`, y en cada push a `dev` | Instala; revisa el lint, el formato y los tipos; corre las pruebas contra un Postgres 18 con pgvector (contenedor de servicio) y compila la SPA y el paquete de la Lambda. ~1,5 min | No |
| **CD** (`.github/workflows/cd.yml`) | En cada push a `main`, o a mano (*Actions* → **CD** → *Run workflow*) | Verifica las credenciales del lab y corre `infra/aws-academico/desplegar.sh` | Sí, con las credenciales de la sesión |

- **Si cambian solo `docs/` o archivos Markdown, no corre nada.**
- Un push nuevo a la misma rama cancela el CI anterior. **Los despliegues nunca se cancelan ni corren dos a la vez**: Terraform quedaría a medias.
- El repo es privado: tiene 2 000 minutos de Actions al mes.
- Sin protección de rama (repo privado en el plan Free), «CI en verde antes del merge» y «a `main` solo el arquitecto» son acuerdos del equipo (`CONTRIBUTING.md`).

## Qué hace un despliegue (`desplegar.sh`)

Es lo que corre el CD, y se puede correr igual desde una máquina local.

1. **Revisa** que las credenciales sirvan, que exista el bucket del estado de Terraform y que la BD esté `available`.
2. **Compila y empaqueta** en `.build/lambda/`: la API en un solo archivo (esbuild), la SPA (`web/`) y el certificado de RDS.
3. **Corre las migraciones pendientes** contra la RDS, desde el runner (la BD es pública con TLS, A-02). Corren **antes** de publicar el código, mientras la versión anterior sigue sirviendo: por eso son aditivas (`docs/desarrollo/guia-implementacion.md` §3). Si una falla, el despliegue se corta y el código nuevo no se publica.
4. **`terraform apply`**: sube el código nuevo y aplica cualquier cambio de `infra/aws-academico/main.tf`. En el primer despliegue va antes de las migraciones, porque es el que crea la BD.
5. **Crea el usuario `admin`** si la BD no tiene usuarios.
6. Deja la URL y el commit desplegado en el resumen del job. `/api/salud` devuelve el mismo commit.

Es idempotente: si nada cambió, no cambia nada.

### Terraform en este proyecto

`main.tf` describe la infraestructura, y Terraform la crea o la ajusta para que coincida. Lo que recuerda haber creado (el **estado**) vive en el bucket `matp-tfstate-<cuenta>`, con bloqueo: así la máquina del arquitecto y el runner de GitHub, que es desechable, ven lo mismo.

| Lo gestiona Terraform | Lo crean los scripts, fuera de Terraform |
|---|---|
| La Lambda, su Function URL y sus permisos, su grupo de logs | Los dos buckets: una SCP del lab hace fallar al recurso de bucket de Terraform |
| La RDS, su security group y su parameter group (TLS obligatorio) | Los secretos de SSM, para que nunca queden en el estado |
| La configuración del bucket de medios: privado, versionado, ciclo de vida y CORS | |
| El parámetro `/matp/BETTER_AUTH_URL` | |

**La RDS tiene protección contra borrado.** Si un cambio en `main.tf` obligara a reemplazarla, el `apply` falla en vez de borrar los datos. Solo `levantar.sh bajar` la quita.

## Cómo despliega el arquitecto

1. **Abre el Learner Lab** (*Start Lab*) y copia las credenciales de la sesión (*AWS Details* → *AWS CLI*) a `~/.aws/credentials`, en el perfil `default`. Las credenciales no traen la región: la primera vez, corre `aws configure set region us-east-1`.
2. **Enciende la BD** si está detenida (casi siempre lo está, para no gastar crédito):
   ```bash
   aws rds start-db-instance --db-instance-identifier matp-bd
   aws rds wait db-instance-available --db-instance-identifier matp-bd    # ~5 min
   ```
3. **Carga las credenciales en GitHub** (necesita `gh` con la sesión iniciada). Las copia sin mostrarlas:
   ```bash
   bash infra/aws-academico/cargar-credenciales.sh
   ```
4. **Abre el PR de `dev` hacia `main`,** revísalo y haz el merge. El CD arranca solo (pestaña *Actions*).
5. **Al terminar, apaga la BD:** `aws rds stop-db-instance --db-instance-identifier matp-bd`. *End Lab* no la detiene, y AWS la vuelve a encender sola a los 7 días. Es lo único que gasta crédito de verdad (~0,037 USD por hora encendida).

**Para relanzar sin un merge:** *Actions* → **CD** → *Run workflow* sobre `main`, o `bash infra/aws-academico/desplegar.sh` desde tu máquina (necesita Terraform; `TERRAFORM=<ruta>` si no está en el PATH).

**En Git Bash (Windows),** los comandos que nombran algo que empieza con `/` (SSM, logs) van con `MSYS_NO_PATHCONV=1` delante; si no, Git Bash lo convierte en una ruta de Windows. Los scripts ya lo hacen.

## Si falla

El job dice qué pasó en su resumen y en el log.

| Mensaje o síntoma | Qué pasó | Qué hacer |
|---|---|---|
| «Credenciales vencidas o ausentes» | Pasaron 4 h, el lab está cerrado o no se cargaron | Abre el lab, corre `cargar-credenciales.sh` y *Re-run jobs* |
| «La BD matp-bd está «stopped»» | La RDS está detenida | Enciéndela (paso 2) y *Re-run jobs* |
| «No existe matp-tfstate-…» | El entorno nunca se levantó en esta cuenta | `levantar.sh` (abajo) |
| Falla `pnpm build` | El código en `main` no compila | No debería pasar si el CI estaba en verde. Arregla en `dev` y repite el PR |
| Falla `terraform apply` | AWS rechaza un cambio de infraestructura (por ejemplo, uno que reemplazaría la BD) | Lee el error en el log. Revierte o ajusta el cambio en `dev` |
| Falla `pnpm migrar` | Una migración con error. El código nuevo no llegó a publicarse: sigue la versión anterior | Ver «Si una migración falla», abajo |
| Despliega bien, pero la app responde «Error interno» | Error en tiempo de ejecución | `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/matp-api --since 15m` |

### Si una migración falla

Cada migración corre en su transacción: la que falló **no dejó nada en la RDS y no quedó registrada como aplicada**. En el próximo despliegue vuelve a correr primero, así que no sirve agregar una migración nueva que la arregle.

1. **Corrige ese mismo archivo** en un PR hacia `dev`. Es la única excepción a «una migración mergeada no se edita»: nunca se aplicó en AWS.
2. Avisa al equipo: en sus BD locales esa migración sí se aplicó, con la versión vieja. Cada uno recrea la suya (`pnpm db:down`, `docker volume rm matp_pgdata`, `pnpm db:up`, `pnpm migrar` y `pnpm sembrar`).
3. Despliega de nuevo.

Casi siempre falla por los datos que hay en AWS y no en local: por ejemplo, un `not null` sobre una tabla con filas. Por eso, antes del merge a `main`, conviene probar las migraciones nuevas sobre una BD local con datos (`pnpm sembrar`).

## Levantar el entorno desde cero, o bajarlo

Se hace una vez por cuenta. **Crear y borrar recursos en la cuenta del lab se consulta con el arquitecto**: la cuenta es compartida con INF384, cuyos recursos no se tocan.

```bash
bash infra/aws-academico/levantar.sh          # buckets, secretos en SSM y primer despliegue (~10 min)
bash infra/aws-academico/levantar.sh bajar    # destruye todo, salvo el bucket del estado de Terraform
```

Crea (A-09) `matp-api` (Lambda y su URL), `matp-bd` (RDS), `matp-medios-<cuenta>` y `matp-tfstate-<cuenta>` (S3), y los secretos bajo `/matp/` (los lee la Lambda) y `/matp-infra/` (solo el despliegue).

**La contraseña del usuario `admin`** la genera `levantar.sh`. Es solo la inicial: si alguien la cambia desde la app, SSM sigue guardando la vieja. Para leerla, en tu terminal (nunca en un chat ni en un PR), con las credenciales vigentes del lab y la región configurada (paso 1 de «Cómo despliega el arquitecto»):

```bash
MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /matp-infra/ADMIN_CONTRASENA --with-decryption --query Parameter.Value --output text
```

### Encender la IA (RIA-01, RIA-02)

La IA viene apagada (`config.ts`). Para encenderla en la nube, se crean cuatro parámetros bajo `/matp/`. Al arrancar, la Lambda copia a su entorno todo lo que hay bajo esa ruta (`api/src/lambda.ts`), así que no hace falta tocar Terraform, el CD ni los secretos de GitHub. **Se hace una vez por entorno, no en cada despliegue.** Solo hay que repetirlo después de `levantar.sh bajar`, que borra `/matp/`, o si el lab se resetea.

**Por qué no van en un `.env` ni en Terraform:** la Lambda no ve tu `.env`. Si las claves fueran variables definidas en Terraform, quedarían en texto plano en el estado y en la consola de la Lambda. SSM es el mismo lugar que usan `DB_PASSWORD` y `BETTER_AUTH_SECRET`.

**Las claves:**

| Parámetro | De dónde sale |
|---|---|
| `GROQ_API_KEY` | console.groq.com › API Keys › Create API Key |
| `CLOUDFLARE_ACCOUNT_ID` | dash.cloudflare.com: barra derecha de Workers & Pages, o la URL del panel |
| `CLOUDFLARE_API_TOKEN` | My Profile › API Tokens › Create Token, plantilla **Workers AI** (permiso *Account · Workers AI · Read*), limitado a la cuenta. Se muestra una sola vez |

**Cómo se cargan:** en tu terminal de Git Bash, no en un chat ni con `!` de Claude Code, que no es interactivo. Primero, las credenciales vigentes del lab en `~/.aws/credentials`.

Corre **una línea a la vez**. Con `read -rs` el cursor queda quieto y no muestra nada: pega el valor y pulsa Enter. Si pegas varias líneas juntas, cada `read` se queda con la línea siguiente como valor.

```bash
export AWS_REGION=us-east-1 MSYS_NO_PATHCONV=1
read -rs V && aws ssm put-parameter --name /matp/GROQ_API_KEY --type SecureString --overwrite --value "$V"
read -rs V && aws ssm put-parameter --name /matp/CLOUDFLARE_ACCOUNT_ID --type SecureString --overwrite --value "$V"
read -rs V && aws ssm put-parameter --name /matp/CLOUDFLARE_API_TOKEN --type SecureString --overwrite --value "$V"
aws ssm put-parameter --name /matp/IA_HABILITADA --type String --overwrite --value si
unset V
```

Para comprobar que están, sin ver los valores:

```bash
aws ssm describe-parameters --parameter-filters "Key=Path,Values=/matp/" --query "Parameters[].Name" --output text
```

**Cuándo rigen:** desde el próximo despliegue, o cuando la Lambda arranque instancias nuevas. Las que ya están corriendo conservan los valores de cuando arrancaron. **Para apagar la IA,** pon `IA_HABILITADA` en `no` y despliega. **Mientras el museo no lo autorice, solo con datos sintéticos** (D-01, RNF-18): con la IA encendida, el texto de las piezas sale a Groq y a Cloudflare.

## Respaldo

Lo define A-04: backups automáticos de RDS (7 días, con recuperación a un punto en el tiempo) y versionado de S3. **Antes de cada demo o entrega, saca un snapshot manual:**

```bash
aws rds create-db-snapshot --db-instance-identifier matp-bd --db-snapshot-identifier matp-bd-$(date +%Y%m%d)
```

## Cambiar el pipeline

- Un cambio en el CI se prueba en el mismo PR que lo cambia: el CI corre con la versión del PR.
- Un cambio en el CD solo se prueba al desplegar. Si es grande, avisa al arquitecto antes del merge a `main`.
- **Nunca pongas secretos en el YAML.** Los de AWS los carga `cargar-credenciales.sh`; los demás viven en SSM.
- Fija la versión de cada herramienta nueva, como Terraform en `cd.yml`.

Lo que más valdría agregar, si hace falta: pruebas de punta a punta con Playwright en el CI (atrapan errores de la SPA que los tipos no ven) y Dependabot para las dependencias.
