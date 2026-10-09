# Pasos humanos

Actualizado el 2026-10-08 (noche). **No quedan pasos pendientes**: R1 se hizo el 2026-10-08. Lo demás lo corre el agente desde la PC del arquitecto en Lima. La tarde del paso 7 se reemplazó por el frío provocado (`bench/cold-forced.ts`, DECISIONS).

Reglas:
- **Los secretos van directo a `.env`**, nunca al chat. Al chat solo va lo marcado como "Devuélveme".
- Rutas de consola vigentes al 2026-10-08. Si la UI cambió, anota cómo se llama ahora y lo corrijo aquí.
- No agregues tarjeta en ningún servicio. Si alguno **la exige** para seguir, detente y avísame: es justo lo que decide RNF-13.

Ya hechos: H1 (Excel en `data/private/`), H2 (región N. Virginia), H9 (`lab` en GitHub), pasos 1 a 6 y P-01 a P-06 (2026-10-08). Ya no aplican: H3 (GCP) y E5, por D-10; R2 e Images, por D-12; el paso 7, por el frío provocado.

---

## R1. Dar a Render acceso al repo (hecho el 2026-10-08)
Render respondió *"passed in repository URL is invalid or unfetchable"*. La GitHub App ya tenía acceso al repo: lo que faltaba se resolvió **del lado de Render**, creando un servicio desde su dashboard, y con eso quedó vinculado GitHub.
1. github.com → avatar → **Settings** → **Applications** → **Installed GitHub Apps** → **Render** → **Configure** → **Repository access**: el repo tiene que figurar ahí.
2. Si `create.sh` sigue respondiendo *"unfetchable"*: dashboard.render.com → **New** → **Web Service** → conecta GitHub y elige el repo. Con eso, la API ya puede leerlo. El servicio creado así **no se usa** (queda en otra región y rama): el del lab lo crea `create.sh`.
- **Verificación:** `bash infra/render/create.sh` imprime `RENDER_SERVICE_ID=srv-…` (2026-10-08: `srv-db46jtrbc2fs73aq7eeg`, Virginia).

---

## Ruta mínima (en este orden)

### 1. Docker Desktop encendido (H0, 1 min)
- **Verificación:** `docker info --format "{{.ServerVersion}}"` imprime una versión.

### 2. Neon (H4, 10 min)
1. <https://console.neon.tech> → regístrate (con GitHub vale).
2. **New Project**: nombre `mapache-lab`, la versión de Postgres más alta que ofrezca, proveedor **AWS**, región **US East (N. Virginia)**.
3. Dashboard del proyecto → **Connect**:
   - con **Connection pooling** activado, copia la cadena a `.env` como `DATABASE_URL`;
   - con pooling desactivado, como `DATABASE_URL_DIRECT`.
4. Avatar → **Account settings** → **API keys** → **Create new API key** → `.env` como `NEON_API_KEY`. Si solo ves claves de organización: Organization settings → API keys.
5. Settings → General → **Project ID** → `.env` como `NEON_PROJECT_ID`.
- **Devuélveme:** si pidió tarjeta y la versión de Postgres.
**Agente (2026-10-08):** el proyecto quedó en `aws-us-east-2` (Ohio), no en N. Virginia. Estaba vacío, así que se recreó por API en `aws-us-east-1` (`mapache-lab-use1`); `.env` ya apunta ahí. El viejo se puede borrar desde la consola cuando quieras.
Respuesta: No pidió tarjeta. Versión consultada vía comando SQL: PostgreSQL 18.6 (4e955f5) on aarch64-unknown-linux-gnu, compiled by gcc (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0, 64-bit



### 3. Render (H5, 5 min)
1. <https://dashboard.render.com> → regístrate con **GitHub**. Al autorizar la GitHub App: **Only select repositories** → `sistema-guardian-mapache-dsc-de-gestion-de-colecciones` (es privado: sin esto Render no ve el código).
2. Avatar → **Account Settings** → **API Keys** → **Create API Key** → `.env` como `RENDER_API_KEY`.
- **Devuélveme:** si pidió tarjeta.
Respuesta: No pidió tarjeta.

### 4. Cloudflare (H6, 10 min): sin R2
1. ~~Activar R2~~. Respuesta: *"Hay capa gratuita, pero igual pide tarjeta para activar R2."* → R2 descartado (D-12). **No actives R2.**
2. **Account ID:** Workers & Pages → panel derecho *Account ID* → `.env` como `CLOUDFLARE_ACCOUNT_ID`.
3. **Token de despliegue:** avatar → **My Profile** → **API Tokens** → **Create Token** → plantilla **Edit Cloudflare Workers**. Agrega *Account → Workers AI → Read* (ya **no** hace falta *Workers R2 Storage*) → `.env` como `CLOUDFLARE_API_TOKEN`.
4. **Token del runtime** (es el único que va al runtime; por eso aparte y mínimo): **Create Token** → **Create Custom Token** → solo *Account → Workers AI → Read* → `.env` como `CLOUDFLARE_AI_TOKEN`.
5. **Images** (miniaturas, E9): menú → **Images** → mira si se puede activar el plan gratis **sin tarjeta**. No pongas tarjeta.
- **Devuélveme:** si Images se activó sin tarjeta. Si no, las miniaturas se generan en el navegador.
Respuesta: Para activarlo pide también tarjeta incluso en capa gratuita: "To make the most of our storage and delivery features, upgrade your Images plan. A subscription is required to add storage and unlock additional features."

### 4b. Backblaze B2 (D-12, 10 min)
1. <https://www.backblaze.com/sign-up/cloud-storage> → regístrate. **Región: US East** (Reston, Virginia). **No se puede cambiar después.** Verifica el correo.
2. **No crees buckets** (los creo yo, privados).
3. **Caps & Alerts** (menú de la cuenta): pon **US$ 0** (o el mínimo que acepte) como tope diario de almacenamiento y de las clases A, B y C.
Rpta: "Debe introducir una tarjeta de crédito aquí antes de poder editar sus límites."
4. **Application Keys** → **Add a New Application Key**: nombre `mapache-lab`, acceso a **todos los buckets**, **Read and Write**. Copia a `.env`:
   - `keyID` → `S3_ACCESS_KEY_ID`
   - `applicationKey` → `S3_SECRET_ACCESS_KEY` (solo se muestra una vez)
   - el **Endpoint** S3 que aparece en la página de buckets o de la clave (algo como `s3.us-east-005.backblazeb2.com`) → `S3_ENDPOINT`, con `https://` adelante.
   No encontré el endpoint. Supongo se ve recién al crear un bucket.
   **Agente (2026-10-08):** el endpoint sale de la API (`b2_authorize_account`): `https://s3.us-east-005.backblazeb2.com`. Ya está en `.env` (`S3_ENDPOINT`, `S3_REGION`). La región quedó en US East. La clave tiene `writeBuckets`, y los dos buckets se crearon privados (`infra/b2/setup.ts`).
- **Devuélveme:** (a) si en algún momento pidió tarjeta, (b) el texto que muestra Caps & Alerts sobre qué pasa al llegar al tope o sobre las cuentas sin medio de pago, y (c) la región que quedó.

### 5. Decidir P-05 (Vercel) y D-12 (B2) (5 min, en `DECISIONS.md`)
- **P-05 / D-11:** Vercel Hobby es *"non-commercial personal use only"* y no tiene colaboración en equipo. Elige **A** (se acepta con el riesgo documentado y E1 mide Render y Vercel) o **B** (se descarta por términos y E1 solo verifica Render). Es una decisión institucional: no la tomo yo.
Rpta: Opción A.
- **Visto bueno** a D-12 (B2) y a D-02 a D-05 (un "ok" basta).
Ya hice todo lo que pude hacer y respondí lo que tocaba.
- **P-06:** cuánto pesan hoy las fotos reales y cuánto crecen por año (aunque sea un estimado).
Cerca de 3 GB, estimo 1GB por año tal vez. 

### 5b. Solo si P-05 = A: Vercel (5 min)
1. <https://vercel.com/signup> → **Hobby** → regístrate con GitHub. Al autorizar la GitHub App: **Only select repositories** → el repo del lab.
2. Avatar → **Account Settings** → **Tokens** → **Create Token** (alcance: tu cuenta Hobby) → `.env` como `VERCEL_TOKEN`.
- **Devuélveme:** si pidió tarjeta.
No pidió tarjeta

### 6. Dime "listo" y autoriza dos cosas (1 min)
- **"Haz commit y push de `lab`"**: Render (y Vercel) construyen desde GitHub y solo despliegan commits publicados.
- **"Publica el respaldo en `main`"**: GitHub solo ejecuta cron desde la rama por defecto. Copio `infra/backup/github-workflow-backup.yml` a `.github/workflows/backup.yml` en `main` (un solo archivo) y cargo los secretos con `gh`, sin mostrarlos.

**Qué corro yo a partir de aquí, sin pedirte nada** (tras adaptar el código a B2, y a Vercel si P-05 = A; ver el handoff):
```
ENV_FILE=.env npm run migrate -w api && npm run check-extensions -w api   # filtro excluyente en Neon
bash infra/render/create.sh   → anoto RENDER_SERVICE_ID y BENCH_RENDER_URL en .env
bash infra/render/deploy.sh
(bash infra/vercel/deploy.sh, si P-05 = A)
bash infra/b2/setup.sh   → buckets privados, CORS para subidas prefirmadas, ciclo de vida de respaldos
bash infra/cloudflare/setup.sh   → Worker de medios (+ keep-alive si D-11 = Render); anoto MEDIA_WORKER_URL y redespliego
bash infra/backup/github-setup.sh   (secretos del respaldo)
npx tsx bench/setup.ts --target render --file data/synth/matp-20000.xlsx → preflight → E1, E2, E3, E4, E6, E7, E8, E9 (PLAN.md)
```

### 7. ~~Una tarde con la PC encendida~~ (reemplazado el 2026-10-08)
El arquitecto no puede dejar la PC corriendo. El frío se **provoca** en minutos con `bench/cold-forced.ts` dentro de la sesión de mediciones (ver DECISIONS, decisiones del agente). Lo que sigue queda como referencia de `cold.ts`, por si en el producto se quiere ver el keep-alive de Render varias horas.

#### Referencia: `cold.ts` en una tarde
`bench/cold.ts` hace un request cada 20 min durante 4 h y **se arranca a las 17:00** (Lima), para que cruce el fin de la ventana del keep-alive (19:00): las primeras muestras prueban que el keep-alive funciona y las últimas miden el frío real de Render y de Neon (y de Vercel, si P-05 = A: `--targets render,vercel`). Lo arranco yo si la sesión está abierta, o lo corres tú: `npx tsx bench/cold.ts --targets render --interval 20 --count 12`. Mientras corre no se mide nada más (hay un candado).
- Antes, en PowerShell **como administrador**: `powercfg /change standby-timeout-ac 0`.
- Al terminar: `powercfg /change standby-timeout-ac 30` (o el valor que tenías; `powercfg /query` lo muestra).
- PC conectada a la corriente, sin VPN y en la red de casa: `preflight` verifica el ASN.
- **Devuélveme:** qué día lo dejamos correr.

---

## Opcionales (solo si sobra tiempo; no cambian ninguna decisión)

### H8. `.xls` guardado desde Excel (RF-28)
- Abre `data/synth/import-4380.xlsx` en Excel → **Archivo → Guardar como → Libro de Excel 97-2003 (*.xls)** → `data/synth/import-4380-excel.xls`.
- Si no lo haces, el `.xls` generado con SheetJS queda como limitación declarada.

### H7. Fotos reales para E4/E9
- Por defecto uso imágenes **sintéticas** (`--synthetic`): la prueba mide tokens, denegaciones, CPU y miniaturas, y nada de eso depende del contenido. Si quieres la distribución real de tamaños, pon de 20 a 50 fotos sin personas en `data/private/photos/`. Esas sí saldrían a B2 privado.
