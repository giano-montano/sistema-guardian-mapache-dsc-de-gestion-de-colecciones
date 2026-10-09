# Pasos humanos

Checklist del arquitecto, en orden. **Los secretos van directo a `.env`**, nunca al chat. Al chat solo va lo marcado como "Devuélveme". Rutas de consola vigentes al 2026-10-08: si la UI cambió, anota cómo se llama ahora y lo corrijo aquí.

Hay dos archivos de entorno:
- `.env` es la nube (lo usan por defecto los scripts de `bench/` e `infra/`).
- `.env.local` es local (ya existe, con Postgres en Docker). Se activa con `ENV_FILE=.env.local`.

Ya hechos: H1 (Excel en `data/private/`), H2 (región A, N. Virginia), D-07 (Gmail personal).

---

## Antes de empezar (una vez)

### H0. Docker Desktop encendido
- **Para qué:** construir la imagen, el Postgres local y E6.
- **Verificación:** `docker info --format "{{.ServerVersion}}"` imprime una versión.

### H3. GCP con tu Gmail personal (D-07 B)
1. <https://console.cloud.google.com> con tu Gmail personal → selector de proyectos → **Proyecto nuevo**: `mapache-lab`.
2. **Facturación:** menú ☰ → Facturación → **Administrar cuentas de facturación** → **Crear cuenta** (tipo pagada; *no* pidas otra prueba gratuita) → vincula `mapache-lab`.
   - **Devuélveme:** si te ofreció prueba gratuita o no, y si pidió tarjeta (sí o sí la pedirá).
   - Anota en `.env`: `GCP_PROJECT_ID`, `GCP_BILLING_ACCOUNT_ID` y `GCP_REGION=us-east4`.
3. **Presupuesto:** Facturación → **Presupuestos y alertas** → **Crear presupuesto**:
   - alcance: solo `mapache-lab`, todos los servicios;
   - créditos: desmarca promociones/prueba (que mida el costo antes de créditos); deja "Free tier" si aparece aparte;
   - importe especificado **1** (moneda de la cuenta); umbrales **1 %, 10 %, 50 %** de tipo *Real*;
   - notificaciones: correo a administradores de facturación. **No** conectes Pub/Sub todavía.
   - **Devuélveme:** el texto exacto de las casillas de créditos que viste (va a E5).
4. **CLI:** en PowerShell `winget install --id Google.CloudSDK -e`; cierra y abre la terminal. En el prompt de Claude Code:
   - `! gcloud auth login`
   - `! gcloud config set project <GCP_PROJECT_ID>`
   - **Verificación:** `! gcloud config list` muestra tu cuenta y el proyecto.
5. **Qué haré yo:** `bash infra/gcp/setup.sh` (APIs, Artifact Registry con limpieza, cola de Tasks, cuenta de servicio) y `bash infra/gcp/deploy.sh`.

### H4. Neon (región según D-06: AWS US East, N. Virginia)
1. <https://console.neon.tech> → regístrate (GitHub vale). **Anota si pidió tarjeta.**
2. **New Project**: nombre `mapache-lab`, la versión de Postgres más alta que ofrezca, proveedor **AWS**, región **US East (N. Virginia)**.
3. Dashboard del proyecto → **Connect**:
   - con **Connection pooling** activado, copia la cadena a `.env` como `DATABASE_URL`;
   - con pooling desactivado, como `DATABASE_URL_DIRECT`.
4. API key: avatar → **Account settings** → **API keys** → **Create new API key** → `.env` como `NEON_API_KEY`. Si solo ves claves de organización: Organization settings → API keys.
5. **Project ID:** Settings → General → `.env` como `NEON_PROJECT_ID`.
6. **Devuélveme:** si pidió tarjeta y la versión de Postgres.
7. **Qué haré yo:** `ENV_FILE=.env npm run migrate -w api` y `npm run check-extensions -w api` (filtro excluyente).

### H5. Render
1. <https://dashboard.render.com> → regístrate con **GitHub**. Al autorizar la GitHub App: **Only select repositories** → `sistema-guardian-mapache-dsc-de-gestion-de-colecciones` (es privado: sin esto Render no ve el código). **Anota si pidió tarjeta.**
2. Avatar → **Account Settings** → **API Keys** → **Create API Key** → `.env` como `RENDER_API_KEY`.
3. **Devuélveme:** si pidió tarjeta.
4. **Ojo con el ancho de banda:** el plan Hobby incluye 5 GB/mes. **Sin medio de pago, si se pasa, Render apaga los servicios hasta el mes siguiente** (<https://render.com/docs/outbound-bandwidth>). No agregues tarjeta: queremos ver la capa gratuita tal cual.
5. **Qué haré yo:** `bash infra/render/create.sh` y `bash infra/render/deploy.sh` (necesita H9).

### H9. Publicar la rama `lab` en GitHub
- Render construye desde GitHub y el respaldo programado corre en GitHub Actions. Yo no hago push sin tu orden.
- **Qué hacer:** `git push -u origin lab` (o pídeme que lo haga).
- **Verificación:** `git ls-remote --heads origin lab` muestra un hash.

### H6. Cloudflare (R2, Worker, Workers AI)
1. <https://dash.cloudflare.com> → regístrate. Menú → **R2 Object Storage** → activa R2. **Anota si pidió tarjeta** (dato para RNF-13).
2. **Account ID:** Workers & Pages → panel derecho *Account ID* → `.env` como `CLOUDFLARE_ACCOUNT_ID` (no es secreto).
3. **Token de API** (para wrangler y Workers AI): avatar → **My Profile** → **API Tokens** → **Create Token** → plantilla **Edit Cloudflare Workers**. Agrega:
   - *Account → Workers R2 Storage → Edit*
   - *Account → Workers AI → Read*
   - *Account → Vectorize → Edit* (solo si D-04 = Vectorize)
   - Guárdalo en `.env` como `CLOUDFLARE_API_TOKEN`.
4. **Claves S3 de R2** (para URL prefirmadas, E9, y respaldos, E6): **R2 Object Storage** → **Manage API tokens** (a veces "API" → "Manage API Tokens") → **Create API token**:
   - permiso **Object Read & Write**, limitado a los buckets `mapache-lab-media` y `mapache-lab-backups` (si aún no existen, créalo después de que yo corra `setup.sh`, o elige "todos los buckets");
   - copia **Access Key ID** y **Secret Access Key** a `.env` como `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`. Solo se muestran una vez.
5. **Devuélveme:** si pidió tarjeta.
6. **Qué haré yo:** `bash infra/cloudflare/setup.sh` (buckets privados con `r2.dev` desactivado, secreto y deploy del Worker). Luego anoto `MEDIA_WORKER_URL` y redespliego la API.

---

## Durante las mediciones

### H7. Muestra de fotos para E4/E9
- 20 a 50 fotos de piezas en `data/private/photos/` (sin personas identificables). Las fotos sí salen a R2: es la prueba del Worker y solo las ve quien tenga un token.
- **Devuélveme:** la cantidad y el tamaño aproximado. Si prefieres que ninguna foto real salga de tu máquina, dímelo y uso imágenes sintéticas (`--synthetic N`).

### H11. Dejar la máquina despierta para `cold.ts`
- `bench/cold.ts` hace un request cada 20 minutos durante ~10 h. En PowerShell **como administrador**, antes de empezar:
  - `powercfg /change standby-timeout-ac 0`
  - `powercfg /change monitor-timeout-ac 15`
- Al terminar: `powercfg /change standby-timeout-ac 30` (o el valor que tenías; `powercfg /query` lo muestra).
- Conectado a la corriente, sin VPN y en la red de casa: `preflight` verifica el ASN.

### H8. `.xls` guardado desde Excel (opcional, RF-28)
- Abre `data/synth/import-4380.xlsx` en Excel → **Archivo → Guardar como → Libro de Excel 97-2003 (*.xls)** → `data/synth/import-4380-excel.xls`.
- **Devuélveme:** "listo". Si no lo haces, el `.xls` de SheetJS queda como limitación.

### H10. Respaldo programado (E6, RNF-14)
1. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**: `DATABASE_URL_DIRECT`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_BACKUPS` (`mapache-lab-backups`).
2. GitHub solo ejecuta el cron desde la rama por defecto (`main`): hay que copiar `infra/backup/github-workflow-backup.yml` a `.github/workflows/backup.yml` **en `main`**. Te lo preparo cuando digas.
3. **Verificación:** Actions → `backup-postgres` → **Run workflow** → verde. Después yo corro `restore-test.ts --latest`.

---

## Después de cada decisión

- **D-03 (BD alternativa)**, si eliges Supabase: <https://supabase.com/dashboard> → **New project** → región **East US (North Virginia)** → contraseña fuerte. En **Connect** copia:
  - el **Transaction pooler** (puerto 6543) → `ALT_DATABASE_URL`;
  - el **Session pooler** (puerto 5432) → `ALT_DATABASE_URL_DIRECT`. La "Direct connection" es solo IPv6 en Free y no sirve desde Cloud Run ni Render.
  - `ALT_DB_PROVIDER=supabase`.
- **D-02 (embeddings):**
  - Workers AI → nada nuevo: usa `CLOUDFLARE_API_TOKEN` con permiso Workers AI.
  - Gemini → <https://aistudio.google.com> → Get API key → `EMBEDDINGS_API_KEY`.
  - Jina → <https://jina.ai> → clave gratis → `EMBEDDINGS_API_KEY`. **Devuélveme** cuántos tokens gratis trae.
- **D-04 (vectorial):** crea el índice con la dimensión de D-02, métrica *cosine*, en AWS us-east-1 si se puede elegir. URL y clave en `VECTOR_SERVICE_URL` y `VECTOR_SERVICE_API_KEY`.
- **E5 (corte automático):** solo si me dices "actívalo". Antes: Facturación → Presupuestos → tu presupuesto → **Administrar notificaciones** → **Conectar un tema de Pub/Sub** → `budget-alerts`.
