# Pasos humanos

Esta es la checklist del arquitecto. Hazla en orden. **Los secretos van directo a `.env`** (ya está creado y en `.gitignore`), nunca al chat. Al chat solo devuelve lo que se marca como "Devuélveme".

Rutas de consola vigentes al 2026-10-01. Si la UI cambió, anota cómo se llama ahora y lo corrijo aquí.

---

## Ahora (me desbloquean)

### H0. Docker Desktop encendido
- **Qué hacer:** abre Docker Desktop y espera a que diga "Engine running". Lo uso para el Postgres local de F0.
- **Devuélveme:** nada.
- **Verificación:** en la terminal, `docker info --format "{{.ServerVersion}}"` imprime una versión y no un error.

### H1. Excel principal ✅ 2026-10-01 (hoja `Inventario`)
- **Qué hacer:** copia el Excel de ~4 000 filas a `data/private/` (la carpeta ya existe y git la ignora). No le cambies el nombre si tiene varias hojas; dime cuál es la principal.
- **Devuélveme:** el nombre del archivo y de la hoja principal.
- **Verificación:** `git status` **no** muestra el archivo.
- **Qué haré yo:** solo ejecutaré el perfilador, que imprime encabezados, tipos, tasa de llenado y máscaras de formato, nunca valores. Con eso te propongo D-01.

### H2. Decide la región (D-06) ✅ 2026-10-01: A, N. Virginia
- **Qué hacer:** lee D-06 en `DECISIONS.md` y elige A, B o C.
- **Devuélveme:** la letra.
- **Verificación:** ninguna. H4 usa la región que elijas.

### H3. GCP: estado de la cuenta, proyecto y presupuesto *antes* de desplegar
> ⛔ **Bloqueado por D-07** (2026-10-01). La prueba gratuita terminó y una cuenta vencida no califica para la capa gratuita. Primero decide la cuenta (PUCP o personal) en `DECISIONS.md`. Con cualquiera de las dos hay que **activar una cuenta de facturación pagada**, que pide tarjeta. Luego sigue con estos pasos en la cuenta elegida. El ID de facturación que ya pusiste en `.env` solo sirve si eliges la opción A.

1. **Estado de la cuenta.** Ruta: <https://console.cloud.google.com/billing> → tu cuenta de facturación → **Descripción general**.
   - **Devuélveme:** si dice "Prueba gratuita" (con créditos y días restantes) o si es una cuenta pagada, y el **ID de la cuenta de facturación** (`XXXXXX-XXXXXX-XXXXXX`). Ese ID no es un secreto. Anótalo también en `.env` como `GCP_BILLING_ACCOUNT_ID`.
2. **Proyecto.** Ruta: selector de proyectos (barra superior) → **Proyecto nuevo**. Nombre: `mapache-lab`. Luego vincúlalo a la cuenta de facturación en Facturación → **Administrar cuentas de facturación** → **Mis proyectos**.
   - **Devuélveme:** el **ID del proyecto**, que puede diferir del nombre. Anótalo en `.env` como `GCP_PROJECT_ID`.
3. **Presupuesto.** Ruta: Facturación → **Presupuestos y alertas** → **Crear presupuesto**.
   - Alcance: solo el proyecto `mapache-lab`, con todos los servicios.
   - **Créditos:** desmarca las **promociones / créditos de prueba gratuita**, para que el presupuesto mida el costo *antes* de los créditos. Si la pantalla separa "Free tier" de las promociones, deja marcado solo "Free tier".
   - **Anota exactamente qué casillas ofrecía la pantalla**: va al informe de E5.
   - Importe: "Importe especificado", **1** (en la moneda de la cuenta).
   - Umbrales: **1 %, 10 % y 50 %**, de tipo "Real" (*Actual*).
   - Notificaciones: correo a los administradores de facturación. Deja **sin** conectar Pub/Sub por ahora; lo conecto yo en E5 si decides activar el corte automático.
   - **Devuélveme:** la captura o el texto de las opciones de créditos que viste.
   - **Verificación:** el presupuesto aparece en la lista con 3 umbrales.
4. **CLI de gcloud.** En PowerShell: `winget install --id Google.CloudSDK -e`. Luego cierra y reabre la terminal y, en el prompt de Claude Code, escribe:
   - `! gcloud auth login`
   - `! gcloud config set project <ID_DEL_PROYECTO>`
   - **Verificación:** `! gcloud config list` muestra tu cuenta y tu proyecto. Yo habilito las APIs (Run, Artifact Registry, Cloud Build, Cloud Tasks, Pub/Sub, Monitoring) con la CLI.

### H4. Neon (después de H2)
1. Ruta: <https://console.neon.tech> → regístrate (GitHub vale).
   - **Anota si pidió tarjeta.**
2. **New Project**:
   - nombre `mapache-lab`;
   - Postgres: la versión más alta que ofrezca;
   - proveedor **AWS**;
   - región según D-06: A → *US East (N. Virginia)*, B → *South America (São Paulo)*, C → *US East (Ohio)*.
3. En el dashboard del proyecto → **Connect**. Copia dos cadenas a `.env`:
   - con **Connection pooling** activado → `DATABASE_URL`;
   - con pooling desactivado → `DATABASE_URL_DIRECT`.
4. Ruta: avatar → **Account settings** → **API keys** → **Create new API key**. Guárdala en `.env` como `NEON_API_KEY`.
5. **Devuélveme:**
   - el **Project ID** (Settings → General), que también va en `.env` como `NEON_PROJECT_ID`;
   - si pidió tarjeta;
   - la versión de Postgres elegida.
6. **Verificación:** en **SQL Editor**, ejecuta esto y pégame el resultado, que no contiene datos sensibles:
   ```sql
   select name, default_version from pg_available_extensions
    where name in ('pg_trgm','unaccent','vector') order by 1;
   select cfgname from pg_ts_config where cfgname = 'spanish';
   ```

### H5. Render
1. Ruta: <https://dashboard.render.com> → regístrate con **GitHub**. Al autorizar la GitHub App, elige **Only select repositories** → `sistema-guardian-mapache-dsc-de-gestion-de-colecciones`.
   - **Anota si pidió tarjeta.**
2. Ruta: avatar → **Account Settings** → **API Keys** → **Create API Key**. Guárdala en `.env` como `RENDER_API_KEY`.
3. **Devuélveme:** si pidió tarjeta. El servicio lo creo yo vía API o `render.yaml`.
4. **Verificación:** la hago yo con la API (`GET /v1/owners`).

### H6. Cloudflare
1. Ruta: <https://dash.cloudflare.com> → regístrate.
2. Ruta: menú lateral → **R2 Object Storage** → activa R2.
   - **Anota si pidió tarjeta**: es un dato para RNF-13.
3. **Account ID:** en **Workers & Pages** (o en la página de inicio de la cuenta), panel derecho → *Account ID*. Va en `.env` como `CLOUDFLARE_ACCOUNT_ID`; no es secreto.
4. Ruta: avatar → **My Profile** → **API Tokens** → **Create Token**.
   - Usa la plantilla **Edit Cloudflare Workers** y agrega el permiso *Account → Workers R2 Storage → Edit*.
   - Guárdalo en `.env` como `CLOUDFLARE_API_TOKEN`.
5. **Devuélveme:** si pidió tarjeta. Los buckets y el Worker los creo yo con `wrangler`.
6. **Verificación:** la hago yo con `npx wrangler whoami`.

---

## Pronto (no bloquean F0)

### H7. Muestra de fotos para E4
- **Qué hacer:** pon de 20 a 50 fotos de piezas en `data/private/photos/`. Que no aparezcan personas identificables.
- **Devuélveme:** la cantidad y el tamaño aproximado.

### H8. Versión .xls hecha con Excel (opcional, para RF-28)
- **Qué hacer:** cuando apruebe D-01 te pasaré `data/private/anon.xlsx`. Ábrelo en Excel → **Archivo → Guardar como → Libro de Excel 97-2003 (*.xls)** → `data/private/anon.xls`.
- **Devuélveme:** "listo". Si no lo haces, lo genero con SheetJS y lo anoto como limitación.

---

## Más adelante (no hagas nada aún)

- Cuenta en la BD alternativa: después de D-03.
- Clave del proveedor de embeddings: después de D-02.
- Cuenta en el servicio vectorial: después de D-04.
- Activar o no el corte automático de billing: decisión en E5.
- Secrets de GitHub Actions para E6.
