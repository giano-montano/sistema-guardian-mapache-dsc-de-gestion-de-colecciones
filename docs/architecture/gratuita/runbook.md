# Runbook de operación (borrador)

Complemento de [`informe-laboratorio.md`](informe-laboratorio.md) (6.7, punto 3). Lo escribió el lab el 2026-10-19 a partir de sus scripts de `infra/`, que están en [`lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/tree/3fa1058/infra): el producto los trae a su propio `infra/` cuando se implemente. Los titulares, los destinatarios de cada aviso y el gestor de secretos se completan **en vivo con el museo** (P-01): van como `<por definir>`. Lo que no se probó en la nube va marcado así.

- La sección 3 (avisos) es para el personal del museo que los recibe.
- Las secciones 2 y 4 son para quien aprovisione o mantenga el sistema.

---

## 1. Cuentas y titulares

| Servicio | Para qué | Titular | Cuota que comparte | Avisos llegan a |
|---|---|---|---|---|
| GitHub (**cuenta de usuario**, no organización) | Repo, respaldo diario y despliegue | `<por definir>` | 2 000 min/mes de Actions, de la cuenta dueña del repo | Correo del titular |
| Vercel Hobby | API y SPA (mismo proyecto, D-13) | `<por definir>`; un solo titular, sin equipo | 4 h de CPU activa y 100 despliegues/día por cuenta | Correo del titular |
| Neon Free | Base de datos | `<por definir>` | 100 CU-h/mes y 1 GB por proyecto | Correo del titular |
| Backblaze B2 | Fotos, Excel subidos, respaldos | `<por definir>` | 10 GB por cuenta | **Nadie**: sin tarjeta no se editan los avisos |
| Cloudflare | Worker de medios y Workers AI | `<por definir>` | 10 000 neuronas/día de Workers AI | Correo del titular |
| Groq | LLM (fuera del lab) | `<por definir>` | Por modelo | El propio error |

Reglas:
- **Ninguna cuenta lleva tarjeta.** Si un alta la exige, se detiene y se reabre la decisión de ese servicio (RNF-13).
- **Cuentas dedicadas al sistema**, porque las cuotas son por cuenta ([Anexo C.3](anexos/C-cuotas.md#c3-cuotas-compartidas-dependen-de-quién-es-dueño-de-la-cuenta)).
- **Segundo factor en todas**, con los códigos de recuperación en poder del museo.
- El correo de cada cuenta tiene que ser **uno que alguien lea**: un aviso que nadie lee equivale a no tener la protección.
- Las contraseñas, los códigos de recuperación y la clave de restauración de B2 van en un gestor de secretos que controle el museo: `<por definir>`. Nunca en el repo.

---

## 2. Aprovisionamiento desde cero

En este orden. Los scripts son los del lab (nombres `mapache-lab-*`, que se renombran). Cada script lee `.env` sin mostrar valores.

**Prerrequisitos:** Node 22, Docker, `gh` con sesión iniciada, `.env` copiado de `.env.example` y los secretos internos generados con `npx tsx tools/src/env-init.ts`.

### 2.1 GitHub
- Repo privado en la cuenta de usuario del titular. Hobby no despliega desde repos privados de una organización (informe 6.7).
- **Verificación:** `gh repo view` muestra el repo.

### 2.2 Neon
1. Proyecto nuevo en **AWS us-east-1 (N. Virginia)**, PostgreSQL 18. La región no se cambia después: si queda en otra, se borra y se crea de nuevo.
2. A `.env`:
   - `DATABASE_URL`: la cadena con *Connection pooling*;
   - `DATABASE_URL_DIRECT`: la cadena sin pooling (migraciones, `COPY`, `pg_dump`);
   - `NEON_API_KEY` y `NEON_PROJECT_ID`.
3. Migraciones y filtro excluyente: `ENV_FILE=.env npm run migrate -w api && ENV_FILE=.env npm run check-extensions -w api`.
- **Verificación:** `check-extensions` pasa (JSONB + GIN, `pg_trgm`, `unaccent`, FTS `spanish`, pgvector).

### 2.3 Backblaze B2
1. Cuenta en **US East**. La región no se cambia después.
2. Una clave por función. **Ninguna clave de la app lleva `deleteFiles`** (D-14):

   | Clave | Buckets | Capacidades | Dónde vive |
   |---|---|---|---|
   | Setup | Todos | Incluye `writeBuckets` | Solo para correr `infra/b2/setup.ts`; se borra después |
   | API | Fotos | `listFiles`, `readFiles`, `writeFiles` | Variables de Vercel |
   | Worker | Fotos | `readFiles`, más `writeFiles` si recibe subidas | Secretos del Worker |
   | Respaldo | Respaldos | `listFiles`, `readFiles`, `writeFiles` | Secretos de GitHub Actions |
   | Restauración | Fotos y respaldos | Las anteriores más `deleteFiles` | **Solo** en el gestor de secretos del museo |

   La retención de los respaldos la aplica el ciclo de vida del bucket, del lado de B2, así que la clave del respaldo tampoco necesita borrar.
3. `npx tsx infra/b2/setup.ts` con la clave de setup: crea los buckets privados, el CORS de la subida prefirmada (con `ALLOWED_ORIGINS` = el origen de Vercel) y el ciclo de vida.
- **Verificación:** el script lista los dos buckets como `allPrivate`.
- **Pendiente en el código:** `setup.ts` todavía no crea la regla de 90 días para `c/` (D-14), y el lab usa una sola clave con todas las capacidades.

### 2.4 Cloudflare
1. `CLOUDFLARE_ACCOUNT_ID`.
2. Token de despliegue (`CLOUDFLARE_API_TOKEN`): plantilla *Edit Cloudflare Workers* más *Workers AI: Read*. No va al runtime.
3. Token del runtime (`CLOUDFLARE_AI_TOKEN`): **solo** *Workers AI: Read*.
4. `KEEPALIVE_RUNTIME=none bash infra/cloudflare/setup.sh`: despliega el Worker de medios y carga sus secretos por stdin.
5. Copia la URL `*.workers.dev` a `.env` como `MEDIA_WORKER_URL`.
- **Verificación:** una foto se ve con un token válido y da 403 con uno vencido. *No probado en la nube.*

### 2.5 Vercel
1. Cuenta Hobby y `VERCEL_TOKEN`.
2. `bash infra/vercel/deploy.sh`:
   - crea el proyecto (Fluid compute, región `iad1`);
   - sincroniza las variables sin mostrarlas;
   - compila y sube con `vercel deploy --prebuilt --prod`.
- **Verificación:** `/health` responde con el SHA del commit, y el login funciona.

### 2.6 Respaldo
1. `bash infra/backup/github-setup.sh`: carga los secretos del respaldo con `gh secret set`.
2. El workflow se trae de `lab@3fa1058` (`infra/backup/github-workflow-backup.yml`) a `.github/workflows/backup.yml`, adaptado a pnpm y al código del producto. Va en la **rama por defecto**, porque GitHub solo corre los cron desde ahí, y su `ref` apunta a la rama del producto: en el lab apuntaba a `lab`.
3. `gh workflow enable backup-postgres`, y una primera corrida a mano: `gh workflow run backup-postgres`.
- **Verificación:**
  - aparece un objeto nuevo en `pg/daily/` del bucket de respaldos;
  - `npx tsx infra/backup/restore-test.ts --latest` restaura y verifica.
- **Probado** el 2026-10-19, por script desde Lima: un dump de Neon subido a B2 y restaurado con `restore-test.ts --latest` (informe, A.8). Desde Actions no corrió.

### 2.7 Cierre
- Revalida cada cuota del [Anexo C](anexos/C-cuotas.md) y anota la fecha de consulta.
- Llena la sección 1 y la tabla de la sección 3 con nombres reales.

### 2.8 Plan B: Render
Solo si hay que dejar Vercel: por sus términos (P-05) o porque la API quedó pausada.
1. `bash infra/render/create.sh` y `bash infra/render/deploy.sh`. Antes, Render tiene que tener GitHub vinculado desde su dashboard (`HUMAN_STEPS.md`, R1).
2. Keep-alive: `KEEPALIVE_RUNTIME=render bash infra/cloudflare/setup.sh`.
3. Para conservar un solo origen (D-13), elige una:
   - un `rewrites` de Vercel hacia Render;
   - o Hono sirve la SPA con `serveStatic`.

---

## 3. Avisos: quién los recibe y qué hace

| Evento | Cómo llega | Destinatario | Qué hacer |
|---|---|---|---|
| Respaldo fallido | Correo de GitHub Actions al dueño del repo | `<por definir>` | 4.1 |
| Cómputo de Neon cerca del límite o agotado | Correo de Neon; la app no carga datos | `<por definir>` | 4.4 |
| CPU activa de Vercel agotada | Correo de Vercel; la app no responde | `<por definir>` | 4.5 |
| Almacenamiento cerca de 8 GB | La app rechaza subidas (HTTP 507); **B2 no avisa** | `<por definir>` | 4.6 |
| Falla la búsqueda semántica o la IA | Mensaje de error en esas funciones; el resto sigue | `<por definir>` | Nada urgente: la cuota diaria se renueva al día siguiente |
| Datos borrados o dañados por error | Lo reporta un usuario | `<por definir>` | 4.2 |
| Foto borrada o reemplazada por error | Lo reporta un usuario | `<por definir>` | 4.3 (hay 90 días) |
| Token o clave por vencer | Correo del proveedor | `<por definir>` | 4.7 |

**Revisión mensual**, porque B2 no avisa: alguien anota el uso del mes en tres paneles:
- la CPU activa de Vercel;
- los CU-h de Neon;
- el almacenamiento de B2.

Si alguno pasa del 50 %, se revisa la fila correspondiente de la tabla de riesgos del informe (6.6).

---

## 4. Procedimientos

### 4.1 Respaldo fallido
1. Abre la ejecución fallida en *Actions*. Causas probables:
   - falta un secreto o venció (*"Falta DATABASE_URL_DIRECT"* fue el error del lab);
   - Neon está suspendido (4.4);
   - se agotaron los minutos de Actions del mes.
2. Corrige la causa y relanza: `gh workflow run backup-postgres`.
3. Verifica que aparece el objeto nuevo en `pg/daily/`.

**Ojo con la retención:** cada dump expira a los 7 días (los diarios) o a los 28 (los semanales), haya o no dumps nuevos. **Si el respaldo falla 28 días seguidos, no queda ninguno.** Por eso el aviso no puede esperar.

### 4.2 Restaurar la base de datos
**Error reciente (menos de 6 h).** Usa el historial de Neon: se restaura la rama a un instante anterior desde la consola. Es más rápido que un dump y no pierde lo hecho antes del error. *No probado en el lab.*

**Desde un dump** (pérdida del proyecto, o un error de hace más de 6 h):
1. Prueba el dump en local: `npx tsx infra/backup/restore-test.ts --latest`. Usa PostgreSQL 18, la misma versión que Neon.
2. Crea una BD vacía, en un proyecto nuevo de Neon (us-east-1) o en una rama nueva, y aplica las extensiones.
3. Restaura con `pg_restore --no-owner --no-privileges --exit-on-error`, usando el `pg_restore` de PostgreSQL 18, contra la conexión directa de esa BD.
4. Corre `ANALYZE`.
5. Verifica conteos, búsqueda por código y búsqueda de texto, como hace `restore-test.ts`.
6. Apunta `DATABASE_URL` y `DATABASE_URL_DIRECT` a la BD restaurada, actualiza los secretos del respaldo y vuelve a desplegar (2.5 y 2.6).

Con un dump real de Neon (20 000 piezas), la restauración completa en local tomó 5,4 s (2026-10-19). *Restaurar **dentro** de Neon no se probó.*

### 4.3 Restaurar fotos (D-14)
Hay **90 días** desde el borrado o la sobrescritura. Después, la versión vieja se elimina sola.

1. Toma la clave de restauración del gestor de secretos. Es la única que puede borrar versiones.
2. Lista las versiones del prefijo afectado, por ejemplo con `aws s3api list-object-versions --endpoint-url <S3_ENDPOINT> --bucket <fotos> --prefix c/`.
3. Según el caso:
   - **Foto borrada:** elimina el **marcador de borrado** con `delete-object` y el `--version-id` del marcador. La versión anterior vuelve a ser la vigente.
   - **Foto sobrescrita:** copia la versión previa sobre la actual.
4. Verifica contra `media_object`: cada referencia de la BD tiene su objeto.

*No probado.* D-14 prevé un script que haga los pasos 2 a 4 y que se use en la restauración documentada antes de la entrega final.

### 4.4 Neon sin cómputo
- La BD queda suspendida hasta el mes siguiente, y el sistema entero se detiene.
- Para que no vuelva a pasar, revisa qué impide que escale a cero: conexiones que no se cierran, tareas programadas o pings que la despiertan.
- **Última opción**, porque la cuota es por proyecto: restaura el último dump en un proyecto nuevo (4.2) y apunta la app a él.

### 4.5 Vercel pausado
- Hobby pausa la función al agotar la CPU activa, y espera 30 días.
- Activa el plan B (2.8): el código es el mismo.
- Para que no vuelva a pasar, revisa los arranques en frío y la frecuencia de logins (informe 5.1 y 5.8).

### 4.6 Almacenamiento cerca de 8 GB
1. Mide cuánto ocupan las fotos y miniaturas (suma de `media_object`) y cuánto los dumps.
2. Concilia B2 contra `media_object` para borrar huérfanos. Necesita la clave de restauración.
3. Si no alcanza, aplica lo previsto en P-06:
   - guardar una versión de consulta comprimida de las fotos;
   - o mover los respaldos a otro proveedor.

### 4.7 Rotar secretos
- **`BETTER_AUTH_SECRET`:** cambiarlo cierra todas las sesiones.
- **`MEDIA_TOKEN_SECRET`:** se cambia **a la vez** en la API (2.5) y en el Worker (2.4). Mientras no coincidan, las fotos no cargan. Los tokens viven 5 minutos.
- **Claves de B2:**
  1. crea la nueva;
  2. cárgala donde vive (tabla de 2.3);
  3. vuelve a desplegar;
  4. recién entonces borra la vieja.
- **Contraseña de Neon:** actualiza Vercel (2.5) y los secretos del respaldo (2.6).
- **Tokens de despliegue** (`VERCEL_TOKEN`, `CLOUDFLARE_API_TOKEN`): viven en el `.env` de quien despliega y, cuando exista el pipeline, en los secretos de CI.

---

## 5. Prueba periódica de restauración

- **Antes de la entrega final:** una restauración completa documentada, de la BD (4.2) y de las fotos (4.3), con fecha, duración y verificación. Es el criterio de aceptación de RNF-14.
- **Después:** `restore-test.ts --latest` cada `<por definir>` (se sugiere trimestral), anotando el resultado.

---

## 6. Qué falta para que este runbook esté completo

1. Titulares, destinatarios y gestor de secretos (P-01).
2. La regla de 90 días para `c/` en `infra/b2/setup.ts`, las claves de B2 separadas por función y el script de restauración de fotos (D-14).
3. Probar en la nube el Worker de medios y el respaldo disparado por Actions (informe 6.7, punto 2).
4. El pipeline de CI/CD, cuando se defina. Hoy los despliegues son por script desde la máquina de quien despliega.
