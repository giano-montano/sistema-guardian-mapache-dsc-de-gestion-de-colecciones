# Pasos humanos

Actualizado el 2026-10-08, tras descartar Cloud Run (D-10). Es la **ruta mínima**: unos 40 min de consola y una tarde con la PC encendida. Todo lo demás lo corro yo.

Reglas:
- **Los secretos van directo a `.env`**, nunca al chat. Al chat solo va lo marcado como "Devuélveme".
- Rutas de consola vigentes al 2026-10-08. Si la UI cambió, anota cómo se llama ahora y lo corrijo aquí.
- No agregues tarjeta en ningún servicio. Si alguno **la exige** para seguir, detente y avísame: es justo lo que decide RNF-13.

Ya hechos: H1 (Excel en `data/private/`), H2 (región N. Virginia), H9 (`lab` en GitHub). Ya no aplican: H3 (GCP) y E5, por D-10.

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

### 3. Render (H5, 5 min)
1. <https://dashboard.render.com> → regístrate con **GitHub**. Al autorizar la GitHub App: **Only select repositories** → `sistema-guardian-mapache-dsc-de-gestion-de-colecciones` (es privado: sin esto Render no ve el código).
2. Avatar → **Account Settings** → **API Keys** → **Create API Key** → `.env` como `RENDER_API_KEY`.
- **Devuélveme:** si pidió tarjeta.

### 4. Cloudflare (H6, 15 min)
1. <https://dash.cloudflare.com> → regístrate. Menú → **R2 Object Storage** → activa R2.
   - **Devuélveme (importante, P-02):** si para activar R2 te pidió tarjeta o PayPal. **Si la pide, no la pongas todavía**: avísame y seguimos con todo lo que no dependa de R2.
2. **Account ID:** Workers & Pages → panel derecho *Account ID* → `.env` como `CLOUDFLARE_ACCOUNT_ID`.
3. **Token de despliegue:** avatar → **My Profile** → **API Tokens** → **Create Token** → plantilla **Edit Cloudflare Workers**. Agrega *Account → Workers R2 Storage → Edit* y *Account → Workers AI → Read* → `.env` como `CLOUDFLARE_API_TOKEN`.
4. **Token del runtime** (es el único que va a Render; por eso aparte y mínimo): **Create Token** → **Create Custom Token** → solo *Account → Workers AI → Read* → `.env` como `CLOUDFLARE_AI_TOKEN`.
5. **Claves S3 de R2** (respaldos y URL prefirmadas): **R2 Object Storage** → **Manage API tokens** → **Create API token** → permiso **Object Read & Write**, "Apply to all buckets" (los buckets los creo yo después) → `.env` como `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`. Solo se muestran una vez.

### 5. Dime "listo" y autoriza dos cosas (1 min)
- **"Haz commit y push de `lab`"**: Render construye desde GitHub y solo despliega commits publicados.
- **"Publica el respaldo en `main`"**: GitHub solo ejecuta cron desde la rama por defecto. Copio `infra/backup/github-workflow-backup.yml` a `.github/workflows/backup.yml` en `main` (un solo archivo) y cargo los secretos con `gh`, sin mostrarlos.

**Qué corro yo a partir de aquí, sin pedirte nada:**
```
ENV_FILE=.env npm run migrate -w api && npm run check-extensions -w api   # filtro excluyente en Neon
bash infra/render/create.sh   → anoto RENDER_SERVICE_ID y BENCH_RENDER_URL en .env
bash infra/render/deploy.sh
bash infra/cloudflare/setup.sh   → buckets privados, Worker de medios + keep-alive; anoto MEDIA_WORKER_URL y redespliego
bash infra/backup/github-setup.sh   (secretos del respaldo)
npx tsx bench/setup.ts --target render --file data/synth/matp-20000.xlsx → preflight → E1, E2, E3, E4, E6, E7, E8, E9 (PLAN.md)
```

### 6. Una tarde con la PC encendida (H11, sin intervención)
`bench/cold.ts` hace un request cada 20 min durante 4 h y **se arranca a las 17:00** (Lima), para que cruce el fin de la ventana del keep-alive (19:00): las primeras muestras prueban que el keep-alive funciona y las últimas miden el frío real de Render y de Neon. Lo arranco yo si la sesión está abierta, o lo corres tú: `npx tsx bench/cold.ts --targets render --interval 20 --count 12`. Mientras corre no se mide nada más (hay un candado).
- Antes, en PowerShell **como administrador**: `powercfg /change standby-timeout-ac 0`.
- Al terminar: `powercfg /change standby-timeout-ac 30` (o el valor que tenías; `powercfg /query` lo muestra).
- PC conectada a la corriente, sin VPN y en la red de casa: `preflight` verifica el ASN.
- **Devuélveme:** qué día lo dejamos correr.

### 7. Cerrar decisiones (5 min, cuando quieras)
En `DECISIONS.md`, arriba del todo:
- **Visto bueno** a D-02 (Workers AI), D-03 (Neon), D-04 (pgvector) y D-05 (`worker_thread`), que quedaron cerradas por descarte. Un "ok" basta. Si alguna medición las reabre, te aviso con el número.
- **P-01 a P-04**: son preguntas de personas o de la institución. Para el lab basta P-03 (horario); las demás son para el documento y para el grupo.

---

## Opcionales (solo si sobra tiempo; no cambian ninguna decisión)

### H8. `.xls` guardado desde Excel (RF-28)
- Abre `data/synth/import-4380.xlsx` en Excel → **Archivo → Guardar como → Libro de Excel 97-2003 (*.xls)** → `data/synth/import-4380-excel.xls`.
- Si no lo haces, el `.xls` generado con SheetJS queda como limitación declarada.

### H7. Fotos reales para E4/E9
- Por defecto uso imágenes **sintéticas** (`--synthetic`): la prueba mide tokens, denegaciones, CPU y miniaturas, y nada de eso depende del contenido. Si quieres la distribución real de tamaños, pon de 20 a 50 fotos sin personas en `data/private/photos/`. Esas sí saldrían a R2 privado.
