# Levantar todo en local

## Lo que necesitas

| Herramienta | Versión | Cómo |
|---|---|---|
| Node | 22, la última menor (React Router pide 22.22 o más) | <https://nodejs.org> o `nvm install 22` (el repo trae `.nvmrc`) |
| pnpm | 10 | `npm install -g pnpm@10`. Si tienes otra versión, pnpm baja sola la del repo (`packageManager` en `package.json`) |
| Docker | Docker Desktop, o Docker Engine en Linux | En **Windows Home**, Docker Desktop necesita WSL2 |
| Git | Cualquiera reciente | En Windows, Git Bash sirve para los scripts `.sh` |
| GitHub CLI (`gh`) | Opcional | <https://cli.github.com>, y después `gh auth login`. Con `gh`, tu agente de IA abre el PR y hace el merge cuando el CI está en verde. Sin `gh`, lo haces en la web |

No necesitas cuenta de AWS para desarrollar. Solo despliega el arquitecto (A-07).

## Primera vez

```bash
pnpm install       # instala los tres paquetes (api, web, esquemas)
pnpm db:up         # levanta Postgres 18 con pgvector (puerto 5433) y el bucket de medios en MinIO (puerto 9000)
pnpm migrar        # crea las tablas
pnpm sembrar       # crea 4 usuarios y 60 piezas, todos SINTÉTICOS
pnpm dev           # la API (http://localhost:8080) y la SPA (http://localhost:5173)
```

Abre <http://localhost:5173>. Usuarios de la semilla, todos con la contraseña `desarrollo-local`:

| Usuario | Rol | Qué puede hacer |
|---|---|---|
| `admin` | Administrador del sistema | Todo, incluido administrar usuarios |
| `responsable` | Responsable de colecciones | Piezas: ver, crear, editar, dar de baja y restaurar |
| `catalogador` | Catalogador | Piezas: ver, crear y editar |
| `consulta` | Consulta | Solo buscar y ver fichas |

Los roles son un **borrador**: los definitivos dependen del museo (P-04 de la ERS).

## Cómo encajan las piezas en local

```
navegador ──▶ Vite :5173 ──/api/*──▶ API :8080 (tsx watch) ──▶ Postgres :5433 (Docker)
               (SPA con recarga en vivo)
navegador ──PUT y GET con URL prefirmada──▶ MinIO :9000 (Docker, bucket matp-medios)
```

Vite reenvía `/api` a la API. Así la SPA y la API comparten origen, como en producción (D-13), y la cookie de sesión funciona igual. La API se reinicia sola cuando guardas un archivo, y la SPA se recarga sola.

La API no necesita configuración en local. Si quieres cambiar algo (otra BD, otro puerto), copia `api/.env.example` a `api/.env` y descomenta lo que necesites. `api/.env` no se commitea.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | API y SPA con recarga en vivo |
| `pnpm verificar` | Lint, formato, tipos y pruebas: lo mismo que el CI. **Córrelo antes de subir** |
| `pnpm test` | Solo las pruebas. Recrean la BD `matp_test` en cada corrida |
| `pnpm --filter @matp/api exec vitest` | Las pruebas en modo watch |
| `pnpm lint` / `pnpm format` / `pnpm typecheck` | Cada verificación por separado |
| `pnpm build` | Compila la SPA (`web/dist`) y el paquete de la Lambda (`api/dist/lambda`) |
| `pnpm migrar` | Aplica las migraciones pendientes |
| `pnpm sembrar` | Carga los datos sintéticos (solo si la BD no tiene usuarios) |
| `pnpm --filter @matp/api medir-importacion` | Mide la importación de un Excel sintético de 20 000 filas (leer, procesar, cada llamada de aplicar), en una BD aparte (`matp_importacion`). Los resultados van en `rendimiento.md` |
| `pnpm --filter @matp/api medir-consulta` | Mide la búsqueda contra RNF-04 con 20 000 piezas sintéticas, en una BD aparte (`matp_rendimiento`) que rehace en cada corrida. Los resultados van en `rendimiento.md` |
| `pnpm db:up` / `pnpm db:down` | Enciende o apaga el Postgres y el MinIO de Docker (los datos se conservan). MinIO hace de bucket de medios: la SPA sube y lee las fotos directo en él, con URL prefirmadas, como en AWS (A-03) |

**Empezar con la BD vacía:** `pnpm db:down`, `docker volume rm matp_pgdata`, `pnpm db:up`, `pnpm migrar` y `pnpm sembrar`.

**Probar la SPA servida por la API,** como en la Lambda: corre `pnpm build`, entra en `api/` y corre `SPA_DIR=../web/dist BETTER_AUTH_URL=http://localhost:8080 pnpm dev`. Después abre <http://localhost:8080>.

**Probar la IA** (la IA está integrada en el trabajo, no es una pantalla aparte: búsqueda con «también relacionadas por significado» en Piezas, «piezas parecidas» en la ficha, «sugerir campos vacíos» al editar aviso de posible duplicado al registrar, «Completar campos vacíos» con preguntas al registrar y editar, y «Sugerir término con IA» en Vocabularios › Normalización): está apagada por omisión. Para probarla sin red ni claves, levanta la API con `IA_HABILITADA=si` e `IA_PROVEEDOR=simulado` (en `api/.env` o en la terminal); el proveedor simulado no manda nada afuera. Las piezas se indexan solas al guardarlas; para las que ya existen (por ejemplo, la semilla), entra en Configuración › Índice de IA y pulsa «Actualizar el índice» una vez. Con los proveedores reales hacen falta `GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` (planes gratuitos; no configures un método de pago), y **solo con datos sintéticos** mientras el museo no autorice mandar sus datos afuera (D-01, RNF-18). El modelo de Groq por defecto es `openai/gpt-oss-120b` (se cambia con `GROQ_MODELO`; si Groq responde 404, el modelo ya no existe: mira su catálogo). El parecido mínimo de «piezas parecidas» es `IA_UMBRAL_PARECIDAS` (0.7 por defecto, medido con la semilla sintética).

**El contrato de la API** está en <http://localhost:8080/api/openapi.json>. Puedes abrirlo en <https://editor.swagger.io> o importarlo en Postman o Bruno.

## Problemas típicos

| Síntoma | Causa y arreglo |
|---|---|
| `No hay Postgres en localhost:5433` al correr las pruebas | Docker no está corriendo, o falta `pnpm db:up` |
| «El almacenamiento de fotos y documentos no está configurado» o la foto no sube | El MinIO no está corriendo: `pnpm db:up` lo levanta junto con Postgres |
| `port is already allocated` al hacer `pnpm db:up` | Otro Postgres usa el 5433. Apágalo o cambia el puerto en `docker-compose.yml` y en `api/.env` (`DATABASE_URL` y `DATABASE_URL_TEST`) |
| `password authentication failed for user "matp"` aunque Docker está corriendo | Otro Postgres escucha en `[::1]:5433` y `localhost` llega a él. El de Docker escucha solo en `127.0.0.1`: usa `127.0.0.1` en lugar de `localhost` en `DATABASE_URL` y `DATABASE_URL_TEST` |
| «Demasiados intentos» al iniciar sesión | El rate limit de BetterAuth: en local, todos los intentos cuentan como una sola IP. Espera 10 segundos |
| La SPA muestra «Error interno» | Mira la terminal de `pnpm dev`: la API escribe el error ahí |
| `ERR_PNPM_...` al instalar | Borra `node_modules` y vuelve a correr `pnpm install`. Si una dependencia nueva necesita un script de instalación, va en `onlyBuiltDependencies` de `pnpm-workspace.yaml` |
| Los scripts `.sh` fallan con `$'\r': command not found` | El archivo se guardó con CRLF. El repo los fuerza a LF (`.gitattributes`): vuelve a hacer checkout del archivo |
| `pnpm verificar` dice `Code style issues found in N files` en casi todo el repo | Tu clon es anterior a `eol=lf` en `.gitattributes` y salió con CRLF. Con todo commiteado, corre `git rm -rq --cached . && git reset --hard` |
| En Windows: `Filename too long` al clonar, o `spawn ... esbuild.exe ENOENT` o `#module-evaluator` al correr algo | La ruta del repo es muy larga: Windows no pasa de 260 caracteres y `node_modules` anida mucho. Clona en una ruta corta (por ejemplo, `C:\dev\`) y vuelve a correr `pnpm install` |
