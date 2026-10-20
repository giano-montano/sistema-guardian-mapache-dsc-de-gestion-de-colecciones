# Resultados: arquitectura AWS académica (prototipo del curso)

Mismo método, mismo código y mismo dataset que E1 del lab (`RESULTS.md`), ahora en AWS Academy Learner Lab. Cada número lleva su corrida (`run_id`), y los datos crudos están en `results/raw/` y `results/raw/runs/<run_id>.json`.

- **Fecha:** 2026-10-19, de 22:25 a 23:05 en Lima (2026-10-20, de 03:25 a 04:05 UTC).
- **Origen:** Lima, San Isidro (AS265691), con el `preflight` en orden.
- **Plataforma:**
  - Lambda: Node 22.23 en arm64, 1 769 MB (1 vCPU), Function URL en `RESPONSE_STREAM`, rol `LabRole`, fuera de la VPC.
  - RDS for PostgreSQL 18.6, Single-AZ, gp2 de 20 GB, pública con `rds.force_ssl=1`, en `us-east-1`. La clase está en cada tabla.
  - S3 privado y versionado.
  - Todo levantado con `bash infra/aws-academico/levantar.sh` (Terraform 1.16.6, proveedor `aws` 6.x).
- **Dataset:** `synth-20000-s42` (20 000 piezas y 39 340 identificadores), generado con `tools/synth` desde el perfil público (`tools/fixtures/`). Ningún dato real salió de la máquina.
- **Commits:** el `preflight` compara el commit desplegado con el local.
  - `5670fc2`: primera corrida, con `db.t4g.micro` y sin el arreglo de la invocación;
  - `89519e9`: con el arreglo y todavía en `micro`;
  - `4ec6aa8`: configuración final, con `db.t4g.small`.

## Hallazgos que cambiaron el diseño

| # | Hallazgo | Evidencia | Qué se hizo |
|---|---|---|---|
| 1 | Una SCP del Learner Lab **niega `s3:GetBucketObjectLockConfiguration`**, que el recurso `aws_s3_bucket` de Terraform lee siempre | `terraform apply`: *"explicit deny in a service control policy"* | El bucket se crea con la CLI (`levantar.sh`), y Terraform gestiona su versionado, cifrado, ciclo de vida, CORS y bloqueo público |
| 2 | **Con la respuesta en streaming, cada invocación seguía abierta ~30 s:** esperaba a que el pool de `pg` cerrara sus conexiones ociosas. La instancia quedaba ocupada y el siguiente request creaba otra | 426 invocaciones: duración p50 de 30,5 s y 25 arranques en frío. By-code: p50 de 547 ms y p95 de 2 532 ms | `callbackWaitsForEmptyEventLoop = false` en cada request (`api/src/lambda.ts`), el equivalente de `attachDatabasePool` en Vercel. Después: 444 invocaciones, duración p50 de 25 ms y **1** arranque en frío |
| 3 | **`db.t4g.micro` (1 GB) se queda sin memoria durante una importación con 10 usuarios buscando** | RDS: `FreeableMemory` en ~100 MB, swap de 107 a 185 MB y p95 de ~10 s en las fases de staging y aplicación (RNF-05 no pasa) | **`db.t4g.small`** (2 GB). La misma prueba pasa, con un p95 de ≤ 173 ms |
| 4 | El adaptador `hono/aws-lambda` está marcado como obsoleto: Hono pide usar `@hono/aws-lambda` | Aviso en `node_modules/hono/dist/adapter/aws-lambda/handler.js` | Pendiente para el código del producto |

## Latencia en caliente (RNF-04, n=100 con 10 de calentamiento, `db.t4g.small`)

| Escenario | p50 | p95 [IC95] | máx | RNF-04 (5 s) | Vercel p95 (E1) |
|---|---|---|---|---|---|
| by-code | 125 ms | **134 ms** [131–145] | 146 ms | ✓ (también < 3 s) | 253 ms |
| list (paginado) | 179 ms | 194 ms [187–211] | 474 ms | ✓ | 289 ms |
| attr (tesauro, CTE recursiva) | 137 ms | 148 ms [144–165] | 184 ms | ✓ | 266 ms |
| fts (`spanish`) | 126 ms | 142 ms [136–156] | 224 ms | ✓ | 252 ms |

Comando: `ENV_FILE=.env.aws npx tsx bench/latency.ts --targets aws --scenario <s> --n 100 --warmup 10`. Runs `E1-latency-*-20261020T0401…0402`.

Antes del arreglo 2, con `db.t4g.micro` (runs `…T0326…T0331`): by-code de 547/2 532 ms (p50/p95), list de 631/845, attr de 600/931 y fts de 732/980. Con el arreglo y todavía en `micro` (runs `…T0338…T0340`): 127/169, 183/202, 146/158 y 135/150.

## Búsqueda bajo importación (RNF-05: 10 clientes, importación de 4 380 filas a los 30 s, 120 s)

| Fase | `db.t4g.micro` p95 (máx) | `db.t4g.small` p95 (máx) | 5xx (small) | RNF-04 (small) |
|---|---|---|---|---|
| antes | 223 ms (2 570) | 173 ms (392) | 0 % | ✓ |
| subida + staging | 166 ms | 164 ms | 0 % | ✓ |
| staging | **9 970 ms**, con 3,8 % de 5xx | 154 ms | 0 % | ✓ |
| applying | **9 617 ms** | 159 ms | 0 % | ✓ |
| applied | 1 024 ms (4 146) | 158 ms (2 337) | 0 % | ✓ |

Comando: `bench/load.ts --target aws --clients 10 --duration 120 --import data/synth/import-4380.xlsx --import-at 30`. Runs `E1-load-aws-20261020T034602-20ce` (micro) y `…T035848-cd9c` (small). Lote verificado en los dos: 9/9 bloques, 4 380 filas e invariantes OK. Los 4xx (4 a 13 %) son denegaciones por permiso de colección (RNF-08), como en el lab.

## Importación (RF-28)

| Archivo | Clase | Total | Parseo | COPY | Clasificación | Aplicación | RSS pico |
|---|---|---|---|---|---|---|---|
| `matp-20000.xlsx` (9,9 MB; URL prefirmada → S3 → Lambda) | micro | **19,1 s** de 900 s | — | — | — | — | — |
| `import-4380.xlsx` (n=2) | small | 4,3 / 4,6 s | 0,90 / 0,92 s | 0,31 / 0,67 s | 0,11 / 0,11 s | 1,89 / 2,09 s | 298 MB |
| `import-4380.xls` (n=2) | small | 4,6 / 5,0 s | 0,72 / 0,76 s | 0,34 / 0,28 s | 0,15 / 0,12 s | 2,39 / 2,95 s | 409 MB |
| `import-4380.xlsx` (n=2) | micro | 10,2 / 16,7 s | 1,16 / 1,13 s | 0,78 / 0,63 s | 0,43 / 2,29 s | 3,05 / 8,56 s | 258 MB |

Comandos: `bench/setup.ts --target aws --file data/synth/matp-20000.xlsx` y `bench/import.ts --target aws --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 2`. Runs `E1-import-aws-20261020T040309-f03a` (small) y `…T034434-a083` (micro). Vercel: de 3,6 a 4,9 s.

## Exportación de 20 000 piezas (RF-45, RF-48, RF-49), en streaming por la Function URL

| Formato | `db.t4g.small` | Vercel (E8) |
|---|---|---|
| CSV (5,2 MB) | 0,7 / 0,8 s | 0,9 s |
| .xlsx (4,5 MB) | 1,9 / 2,2 s | ≤ 3,2 s |
| PDF (0,6 MB) | 1,9 / 2,4 s | ≤ 2,7 s |

Comando: `bench/export.ts --target aws --repeat 2`. Run `E8-export-aws-20261020T040335-a5a5`. RSS pico de 361 MB, de 1 769 MB. El aviso «instancia reiniciada» del bench no es un reinicio: en Lambda, `/health` cae en otra instancia.

## Arranque en frío (RNF-04)

Cada vuelta cambia la configuración de la función, y eso crea instancias nuevas. Se mide el primer by-code con una sesión ya iniciada. La RDS no escala a cero.

| Vuelta | by-code de punta a punta | Init de Lambda | Init de la app | Lectura de SSM | App (request) |
|---|---|---|---|---|---|
| 1 | 2 739 ms | 1 689 ms | 1 457 ms | 252 ms | 111 ms |
| 2 | 2 596 ms | 1 722 ms | 1 487 ms | 248 ms | 108 ms |
| 3 | 2 444 ms | 1 691 ms | 1 454 ms | 289 ms | 97 ms |
| 4 | 2 137 ms | 1 311 ms | 1 113 ms | 221 ms | 103 ms |
| 5 | 2 447 ms | 1 719 ms | 1 485 ms | 250 ms | 109 ms |

Comando: `bench/cold-lambda.ts --target aws --count 5`. Run `E1-cold-lambda-aws-20261020T034252-6b98`. **Peor caso: 2,7 s**, por debajo de 5 s y de 3 s. Es el mismo peor caso de Vercel con Neon dormido (2,7 s).

## Fotos con URL prefirmada (D-21; equivalente de E4/E9)

- **Subida:** la firma tarda 144 ms y el PUT de 1,8 MB directo a S3, 1 239 ms.
- **Lectura de 1,8 MB:** la primera tarda 1 048 ms (conexión nueva); en caliente, p50 de 147 ms y p95 de 720 ms (n=19).
- **Credenciales:** las URL se firman con las credenciales temporales de `LabRole` (llevan `X-Amz-Security-Token`) y vencen a los 60 s en el lab (300 s en el producto).

| Caso | Esperado | Obtenido |
|---|---|---|
| Range: bytes=0-1023 | 206 | 206 |
| If-None-Match con el ETag | 304 | 304 |
| Firma alterada | 403 | 403 |
| Vigencia alterada (X-Amz-Expires=3600) | 403 | 403 |
| Firma de una pieza usada sobre la clave de otra | 403 | 403 |
| Objeto sin firma (bucket privado) | 403 | 403 |
| PUT con otro tipo de contenido | 403 | 403 |
| PUT con otro tamaño | 403 | 403 |
| Token de lectura de una pieza sin permiso (rol consulta) | 404 | 404 |
| CORS desde la Function URL | 200 | 200 |
| CORS desde un origen ajeno | 403 | 403 |
| URL vencida | 403 | 403 |

Comando: `bench/media-presigned.ts --target aws`. Run `E4-media-presigned-aws-20261020T034126-c250`. **12/12.**

## RNF-19: corte a mitad de un bloque, en Lambda

Se mató el proceso con `SIGKILL` dentro de la transacción del bloque 3 de 9:
- **justo después del corte:** 2/9 bloques y 1 000 filas, sin nada del bloque 3;
- **retoma:** el lote se retomó solo, al consultarlo, cuando venció el lease, sin empujón;
- **resultado:** quedó aplicado a los 67,8 s, con las invariantes OK. **PASA.**

Comando: `bench/resilience.ts --target aws --mode inline --crash-after 2`. Run `E1-resilience-aws-inline-20261020T040410-7bb6`.

## RNF-14: restauración de la BD a un punto en el tiempo

Se usó `restore-db-instance-to-point-in-time`, con el último instante restaurable, en una instancia nueva:
- la instancia quedó **disponible en 13,2 min**;
- los conteos son idénticos a los del origen: 20 000 piezas, 39 340 identificadores, 20 000 filas de auditoría y 12 usuarios;
- la búsqueda de texto funciona (4 306 resultados);
- se pudo escribir después de restaurar;
- la instancia restaurada se borró. **PASA.**

Comando: `ENV_FILE=.env.aws npx tsx infra/aws-academico/restaurar.ts`. Run `E6-restore-rds-20261020T035430-e9f0`.

## Otras verificaciones

| Qué | Resultado |
|---|---|
| pgvector en RDS 18.6 | `vector` **0.8.2** instalado por la migración `002_pgvector.sql` (además de `pg_trgm` 1.6 y `unaccent` 1.1) |
| Migraciones desde la laptop | Corren con `sslmode=verify-full` y el CA de RDS |
| Conexión sin TLS | Rechazada: *"no pg_hba.conf entry … no encryption"* (`rds.force_ssl=1`) |
| Secretos | La Lambda lee 6 parámetros `SecureString` de SSM al iniciar, en 205–289 ms. No están en el código, en Terraform ni en las variables de la función |
| Contraseña de la BD | Argumento de solo escritura (`password_wo`): no queda en el estado de Terraform |
| Estado de Terraform | En S3, con bloqueo nativo (`use_lockfile`) |
| Permisos de la Function URL | `InvokeFunctionUrl` (`FunctionUrlAuthType=NONE`) e `InvokeFunction` (condición `lambda:InvokedViaFunctionUrl`, con `invoked_via_function_url = true` en Terraform). AWS agregó por su cuenta dos sentencias equivalentes: las de Terraform son redundantes pero inofensivas |
| SPA en el mismo origen | `index.html` con `no-cache`, y el bundle de 227 KB (gzip) con `immutable`, en ~135 ms en caliente |
| Siembra de 20 000 piezas | Excel de 9,9 MB por URL prefirmada, importado en 19,1 s. BD de 161,8 MB |

## Lo que no se midió

- **EventBridge Scheduler para tareas periódicas:** está permitido (simulación de IAM) y `LabRole` lo acepta, pero no hay tarea que programar hasta que se diseñe el barrido de lotes.
- **La búsqueda semántica con Workers AI desde Lambda:** queda fuera del núcleo, y su latencia tampoco se midió en la gratuita.
- **El gasto real en el panel del lab:** AWS Budgets tarda hasta 8 h, y la Pricing API está denegada.
