# Plan de trabajo del laboratorio

Actualizado: 2026-10-08, tras descartar Cloud Run (D-10). **[H]** = paso humano (`HUMAN_STEPS.md`), **[D]** = decisión (`DECISIONS.md`).

El lab ya no compara runtimes ni proveedores: el stack sale por descarte (`DECISIONS.md` § Stack propuesto) y aquí se **verifica** que cumple los requisitos exigibles en capas gratuitas sin tarjeta. Cada experimento dice qué número reabriría una decisión.

## Estado

| Experimento | Qué verifica | Estado | Falta |
|---|---|---|---|
| F0 Base local · F1 Datos | — | ✅ Hechas (2026-10-08) | — |
| E1 Runtime: Render Free | RNF-04, RNF-05, RNF-19, keep-alive, frío | Código y bench probados en local | Pasos 2, 3 y 5; tarde del paso 6 |
| E2 Neon | Filtro excluyente, frío tras escalar a cero, pooler | Listo | Paso 2 |
| E3 pgvector + Workers AI | RNF-08/RF-57 en la búsqueda semántica, latencia con embedding | Listo | Paso 4 (`CLOUDFLARE_AI_TOKEN`) |
| E4 Worker de medios | 7 casos denegados, CPU < 10 ms | Probado en local | Paso 4 |
| E6 Respaldo (RNF-14, **exigible**) | pg_dump → R2 programado y restauración | PASA en local | Pasos 4 y 5 |
| E7 Cuotas | 1 GB de Neon, 5 GB de Render, 100 CU-h | Adelanto local | Paso 2 |
| E8 Exportación y atributos | RF-42/43, RF-48/49 en 512 MB | Listo | E1 desplegado |
| E9 Subida de fotos | Prefirmada vs Worker, miniaturas, cuota de R2 | Probado en local | Paso 4 |
| ~~E5 Costo de GCP~~ | — | **No aplica** (D-10) | — |
| ~~E2b Supabase · E3-B servicio vectorial~~ | — | Solo si E2 o E7 reabren D-03 o D-04 | — |

## Orden

```
Paso 2 Neon ──► migrate + check-extensions ─────────┐
Paso 3 Render + paso 5 push ──► render create/deploy ┼─► bench/setup.ts ─► preflight ─► E1 · E2 · E7 · E8
Paso 4 Cloudflare ──► cloudflare/setup.sh (+ keep-alive) ┘                     │
                    └─► embed-build ─► E3 · E4/E9 · E6 (+ paso 5: main)        └─► Paso 6: cold.ts una tarde (17:00–21:00)
```

Ruta crítica: **Neon + Render → E1.5 (búsqueda bajo importación)**. Si Cloudflare se traba por P-02 (tarjeta para R2), E1, E2, E3, E7 y E8 siguen igual: lo único que se detiene es lo que usa R2 (E4, E6 y E9).

## Reglas de medición (valen para todos los experimentos)

1. **Siempre desde Lima** (San Isidro, AS265691) y sin VPN: `preflight` lo verifica por el ASN y no deja medir si no coincide.
2. **El commit medido es el desplegado**: `preflight` compara el `GIT_SHA` de `/health` con tu `git rev-parse`. Los scripts de despliegue se niegan a desplegar con cambios sin commit en `api/`.
3. **Mismo dataset**: `bench/setup.ts` deja `datasetId` en la BD y `preflight` lo compara con el manifiesto.
4. **Una corrida a la vez**: hay un candado en `results/raw/runs/.bench.lock`. Mientras corre `cold.ts` no se mide otra cosa, porque cualquier request calienta la instancia.
5. **Calentamiento descartado y n suficiente**: n ≥ 200 por escenario en latencia caliente, con p95 e IC95. El veredicto es contra el umbral: si el IC95 del p95 cruza el umbral, no hay cumplimiento demostrado.
6. **Nada se promedia al escribir**: una fila por muestra en `results/raw/*.csv`, y `bench/report.ts` genera las tablas.
7. **Frío y caliente se separan con evidencia del servidor** (`X-Instance-Seq=1` o cambio de `X-Instance-Id`, y el segmento `dbconn` de `Server-Timing`), no por intuición.
8. **Después de cada importación de prueba se deshace el lote** (rollback de lab), para que todas las corridas midan sobre la misma base de 20 000 piezas.
9. **Cada cifra de capa gratuita lleva URL oficial y fecha.** Las de este plan son del 2026-10-08.
10. **Mediciones calientes dentro de la ventana del keep-alive** (lunes a sábado, 07:00–19:00 en Lima), o con un request de calentamiento descartado.

## Datasets (F1)

| Archivo (en `data/synth/`, ignorado por git) | Uso | Comando |
|---|---|---|
| `matp-20000.xlsx` + `.manifest.json` | Base de todo (RNF-05: 20 000 piezas) | `npm run synth -w tools -- --rows 20000 --seed 42 --out data/synth/matp-20000` |
| `import-4380.xlsx` / `.xls` | Importación sobre la base (códigos I-20001…, todo altas) | `npm run synth -w tools -- --rows 4380 --seed 7 --code-start 20001 --out data/synth/import-4380` |
| `matp-4380.xlsx` | Comparar fidelidad con el real | `--rows 4380 --seed 42 --out data/synth/matp-4380` |

Fidelidad: `npm run profile-excel -w tools -- data/synth/matp-4380.xlsx --sheet Inventario --json data/synth/matp-4380.profile.json` y luego `npm run compare-profile -w tools -- data/private/profile.json data/synth/matp-4380.profile.json`. Sin el Excel real, el perfil público está en `tools/fixtures/`.

## E1: Runtime (Render Free)

Despliegue: `bash infra/render/create.sh` (una vez) y `bash infra/render/deploy.sh`. Siembra: `npx tsx bench/setup.ts --target render --file data/synth/matp-20000.xlsx`. Render queda con `IMPORT_MODE=worker_thread` y `PARSE_IN_WORKER=1` (D-05).

| Paso | Comando | Qué decide |
|---|---|---|
| 1. Preflight | `npx tsx bench/preflight.ts --targets render` | Nada se mide si falla |
| 2. Caliente | `npx tsx bench/latency.ts --targets render --scenario by-code --n 300 --warmup 30` (y `by-code-variant`, `by-code-miss`, `list`, `ficha`) | **RNF-04**: p95 contra 3 s y 5 s (D-08) |
| 3. Importación por fases | `npx tsx bench/import.ts --target render --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 3` | Parseo, COPY, clasificación, aplicación y RSS pico; .xlsx vs .xls (RF-28) |
| 4. **Búsqueda bajo importación** | `npx tsx bench/load.ts --target render --clients 10 --duration 420 --import data/synth/import-4380.xlsx --import-at 60` | **RNF-05**: p95 por fase de la importación. Reabre D-05 si falla |
| 5. CPU del login | Sale del paso 4 (`cpu` en el `Server-Timing` del login) y `npx tsx bench/latency.ts --targets render --scenario ficha --user bench-consulta-01@lab.local` | Costo de scrypt con 0,1 CPU |
| 6. Resiliencia (RNF-19) | `npx tsx bench/resilience.ts --target render --mode worker_thread --crash-after 2` | Ningún bloque a medias; reanudación sola al arrancar (`RESUME_ON_BOOT=1`) |
| 7. Keep-alive y frío (**tarde del paso 6**) | `npx tsx bench/cold.ts --targets render --interval 20 --count 12`, arrancado a las 17:00 en Lima | Dentro de la ventana: **ninguna instancia nueva** (el keep-alive funciona). Fuera: TTFB del spin-up de Render y `dbconn` del frío de Neon. Confirma que los pings no despiertan a Neon (`neonBefore=idle` en la columna `config` de cada tick) |

Línea base opcional (no decide nada: el adelanto local ya mostró 13,7 s): `PARSE_IN_WORKER=0` en `.env`, redesplegar y repetir el paso 4 con `--mode inline`.

**Criterios:** RNF-04 se cumple si el p95 de `by-code` < umbral en caliente con 20 000 piezas; RNF-05, si también se cumple **durante cada fase** de la importación con 10 clientes; RNF-19, si `final_invariants_ok=1` y `after_crash_invariants_ok=1`.

## E2: Neon

| Paso | Comando |
|---|---|
| Filtro excluyente | `ENV_FILE=.env npm run check-extensions -w api -- --csv results/raw/e2_extensions.csv --target neon` |
| Primera consulta tras escalar a cero | Sale de `cold.ts` (`dbconn`). Si hace falta más n: `npx tsx bench/db.ts cold --db neon --wait-idle` (cada corrida espera unos 5 min) |
| Prepared statements por el pooler | `npx tsx bench/db.ts pooler --db neon --n 200` |
| RTT Lima→BD | `npx tsx bench/db.ts warm --db neon` |
| Consumo oficial | `npx tsx bench/neon-usage.ts snapshot --label antes-E1` … `--label despues-E1` y luego `diff` (CU-h contra 100/mes) |

**Lo reabre:** si el frío de Neon más el resto del request pasa el umbral. Solo entonces se corre E2b con Supabase (`--db alt`; los pasos de alta están en el historial de git de `HUMAN_STEPS.md`).

## E3: Búsqueda semántica (pgvector + Workers AI)

1. `ENV_FILE=.env npm run embed-build -w api -- --target pgvector --batch 50`: anota la latencia por lote, los tokens y las neuronas (frente a 10 000/día).
2. `npx tsx bench/latency.ts --targets render --scenario semantic --user bench-consulta-01@lab.local --n 200`, y lo mismo con `--query iter=1` (iterative scan de pgvector).
3. Caso de cambio: `POST /lab/pieces/:id/move` y `/delete` antes de consultar: no deben aparecer.
4. Peso de los vectores: `npx tsx bench/storage.ts --target render --label con-embeddings` (E7).

**Criterio:** ningún resultado fuera de las colecciones del usuario ni dado de baja (RNF-08/RF-57); latencia total (embedding + búsqueda) frente a D-08.

## E4: Worker de medios (D2) y E9: subida de fotos

`npx tsx bench/media.ts --target render --synthetic 50 --thumb` (con fotos reales: `--photos data/private/photos --n 50`, opcional H7)

- E9: subida por URL prefirmada vs por el Worker; miniatura en el Worker (Images binding: cada imagen+parámetros cuenta 1 de las 5 000 transformaciones/mes gratis, así que **una migración de más de 5 000 fotos no cabe en un mes**; la alternativa es generar las miniaturas en el cliente o con un script local).
- E4: latencia de lectura desde Lima (primera y caliente) y **7 casos que deben denegarse** (sin token, firma alterada, vencido, otra pieza, alcance de escritura, `alg:none` y S3 sin firma).
- CPU por invocación frente a los 10 ms de Free: Cloudflare → Workers → mapache-lab-media → Observability (o `npx wrangler tail`). Ahí también se ven los logs del keep-alive.
- Bucket sin acceso público: `infra/cloudflare/setup.sh` imprime el estado de `r2.dev` y los dominios.

## E6: Respaldo y restauración (RNF-14, exigible)

1. `npx tsx infra/backup/backup.ts` (pg_dump desde Neon → R2).
2. `npx tsx infra/backup/restore-test.ts --latest` (restauración completa en una BD vacía local, con verificación).
3. Programado: `bash infra/backup/github-setup.sh` (secretos) + workflow en `main` (paso 5) → Actions → `backup-postgres` → **Run workflow** → verde → `restore-test.ts --latest` sobre ese dump.

## E7: Cuotas de BD y egress

- Almacenamiento: `npx tsx bench/storage.ts --target render --label base-20k`, después `POST /lab/staging/purge` y `--label sin-staging`, y luego `--label con-embeddings`. Contra 1 GB de Neon.
- Egress: `npx tsx bench/egress.ts --target render --n 30`. Proyecta un mes con `bench/usage-model.json` (7 usuarios, 22 días; editable) frente a Render (5 GB) y Neon (5 GB).
- Cómputo de Neon: `bench/neon-usage.ts` (CU-h) frente a 100 CU-h/mes.

Adelanto local (2026-10-08, Postgres en Docker, 20 000 piezas, vectores de 256 dims): BD de 265 MB = staging 70 + piezas 63 + vectores 49 + auditoría 41 + identificadores 19 + archivos 16. Con bge-m3 (1 024 dims), los vectores serían ≈ 4×.

## E8: Exportación y búsqueda por atributos

- `npx tsx bench/export.ts --target render --repeat 3`: CSV en streaming, .xlsx en memoria y PDF en streaming, con el RSS pico. Si la instancia se reinicia (cambia el id), la exportación completa no puede ir en línea con 512 MB.
- `npx tsx bench/latency.ts --targets render --scenario attr` (tesauro con CTE recursiva), `fts`, `combined` y `list` (paginado): RF-42, RF-43, RNF-04.

## Al cerrar cada experimento

1. `npx tsx bench/report.ts results/raw/<archivo>.csv --by objetivo,metrica` → tabla en `results/RESULTS.md` con fecha, origen, configuración y comando.
2. En 3 a 5 líneas, qué cambió en la decisión. Si un número reabre una decisión, se avisa al arquitecto con ese número.
3. Commit de `results/` (los CSV crudos sí se versionan; no contienen datos reales).
