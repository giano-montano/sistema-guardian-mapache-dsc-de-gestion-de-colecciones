# Despliegue en la AWS académica

El prototipo del curso corre en AWS Academy Learner Lab: Lambda con Function URL, RDS y S3 (D-18). Esta guía explica cómo llega el código ahí, qué hace el arquitecto en cada despliegue y qué hacer si algo falla. El porqué está en A-07, A-08 y A-09 (`docs/architecture/aws-academico/decisiones.md`).

## La idea

El lab tiene dos rarezas que mandan sobre todo lo demás:
- **sus credenciales vencen a las 4 h** y cambian en cada sesión;
- **no deja crear usuarios ni roles**, así que GitHub no puede tener una llave fija.

Por eso se trabaja con **entrega continua** (A-07): el código en `dev` siempre está listo para desplegarse, y desplegar es una decisión del arquitecto. Se toma con un solo gesto, el merge hacia `main`, y lo demás lo hace el CD.

```
dev ──PR de release (lo aprueba y hace merge el arquitecto)──▶ main ──▶ workflow CD ──▶ desplegar.sh
```

**Los desarrolladores no necesitan AWS.** Todo se desarrolla y se prueba en local. Si quieres ver tu cambio en el prototipo, avisa al arquitecto por el grupo.

## Cómo despliega el arquitecto

1. **Abre el Learner Lab** (*Start Lab*) y copia las credenciales de la sesión (*AWS Details* → *AWS CLI*) a `~/.aws/credentials`, en el perfil `default`.
   Las credenciales del lab no traen la región: la primera vez, corre `aws configure set region us-east-1`. En Git Bash (Windows), los comandos que nombran algo con `/` al inicio (SSM, logs) van con `MSYS_NO_PATHCONV=1` delante; si no, Git Bash lo convierte en una ruta de Windows. Los scripts ya lo hacen.
2. **Enciende la BD si está detenida** (casi siempre lo está, para no gastar crédito):
   ```bash
   aws rds start-db-instance --db-instance-identifier matp-bd
   aws rds wait db-instance-available --db-instance-identifier matp-bd    # ~5 min
   ```
3. **Carga las credenciales en GitHub:**
   ```bash
   bash infra/aws-academico/cargar-credenciales.sh
   ```
   Copia las tres credenciales a los secretos del repo sin mostrarlas. Necesitas `gh` con la sesión iniciada.
4. **Abre el PR de `dev` hacia `main`,** revísalo y haz el merge. El workflow **CD** arranca solo (pestaña *Actions*). Tarda unos minutos y, al terminar, deja la URL en el resumen del job.
5. **Al terminar la demo, apaga la BD:** `aws rds stop-db-instance --db-instance-identifier matp-bd`. *End Lab* no la detiene, y AWS la vuelve a encender sola a los 7 días.

**Para desplegar sin un merge** (por ejemplo, para relanzar después de un error): *Actions* → **CD** → *Run workflow* sobre `main`. También se puede desplegar desde tu máquina con `bash infra/aws-academico/desplegar.sh`, que hace lo mismo que el CD. Necesita Terraform: `TERRAFORM=<ruta>` si no está en el PATH.

## Qué hace el despliegue (`desplegar.sh`)

1. Verifica que las credenciales sirvan y que la BD esté disponible.
2. Compila la SPA (Vite) y la API (esbuild, un solo archivo) y arma el paquete (`.build/lambda/`).
3. Corre `terraform apply`: sube el código nuevo y aplica cualquier cambio de infraestructura de `infra/aws-academico/main.tf`.
4. Corre las migraciones pendientes contra la RDS, desde el runner.
5. Crea el usuario `admin` si la BD no tiene usuarios.

Es idempotente: si nada cambió, no cambia nada.

## Si falla

El job dice qué pasó en el resumen (*Annotations*) y en el log.

| Mensaje o síntoma | Qué pasó | Qué hacer |
|---|---|---|
| «Credenciales vencidas o ausentes» | Pasaron 4 h, el lab está cerrado o no se cargaron | Abre el lab, corre `cargar-credenciales.sh` y *Re-run jobs* |
| «La BD matp-bd está «stopped»» | La RDS está detenida | Enciéndela (paso 2) y *Re-run jobs* |
| «No existe matp-tfstate-…» | El entorno nunca se levantó en esta cuenta | Corre `levantar.sh` (abajo) |
| Falla `pnpm build` o una prueba de tipos | El código en `main` no compila | No debería pasar si el CI de `dev` estaba en verde. Arregla en `dev` y vuelve a hacer el PR |
| Falla `terraform apply` | Un cambio de infraestructura que AWS rechaza (por ejemplo, uno que reemplazaría la BD protegida) | Lee el error en el log. Revierte el cambio en `dev` o ajústalo |
| Falla `pnpm migrar` | Una migración con error | Las migraciones son transaccionales: la que falló no dejó nada. Arréglala en una migración nueva y despliega de nuevo |
| El despliegue pasa, pero la app responde «Error interno» | Error en tiempo de ejecución | Logs en CloudWatch: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/matp-api --since 15m` |

## Levantar el entorno desde cero, o bajarlo

Se hace una vez por cuenta, o si se quiere empezar de cero. **Crear y borrar recursos en la cuenta del lab se consulta con el arquitecto** (la cuenta es compartida con INF384).

```bash
bash infra/aws-academico/levantar.sh          # buckets, secretos en SSM y primer despliegue (~10 min)
bash infra/aws-academico/levantar.sh bajar    # destruye todo, salvo el bucket del estado de Terraform
```

Lo que crea (A-09): `matp-api` (Lambda y su URL), `matp-bd` (RDS), `matp-medios-<cuenta>` y `matp-tfstate-<cuenta>` (S3), y los secretos bajo `/matp/` y `/matp-infra/` en SSM.

**La contraseña del usuario `admin`** la genera `levantar.sh` y vive en SSM. Para leerla, en tu terminal (nunca en un chat ni en un PR):

```bash
MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /matp-infra/ADMIN_CONTRASENA --with-decryption --query Parameter.Value --output text
```

## Respaldo y restauración

Los define A-04: backups automáticos de RDS (7 días, recuperación a un punto en el tiempo) y versionado de S3. **Antes de cada demo o entrega, saca un snapshot manual:**

```bash
aws rds create-db-snapshot --db-instance-identifier matp-bd --db-snapshot-identifier matp-bd-$(date +%Y%m%d)
```
