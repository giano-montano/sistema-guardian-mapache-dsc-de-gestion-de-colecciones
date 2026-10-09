# Plan de trabajo del laboratorio

Actualizado: 2026-10-08. **[H]** = paso humano (`HUMAN_STEPS.md`), **[D]** = decisión del arquitecto (`DECISIONS.md`).

## Estado

| Fase | Estado | Qué falta |
|---|---|---|
| F0 Base local | ✅ Hecha (2026-10-08) | — |
| F1 Datos | ✅ Hecha: sintético desde estadísticas (D-01 replanteada) | — |
| E1 Runtime | Código y bench listos y probados en local | H3, H4, H5, H9 |
| E2 PostgreSQL | Listo | H4; D-03 para E2b |
| E3 Vectorial | Listo con proveedor `fake` | D-02, D-04 y sus claves |
| E4 Worker de medios | Probado en local con `wrangler dev` | H6, H7 |
| E5 Costo | Scripts listos; el corte automático no se activa | H3 |
| E6 Respaldo (RNF-14, **exigible**) | Probado en local: dump 19,9 MB, restauración 8,7 s, PASA | H6, H10 |
| E7 Cuotas de BD y egress | Listo; hay un adelanto local | H4 |
| E8 Exportación y búsqueda por atributos | Listo | E1 desplegado |
| E9 Subida de fotos | Probado en local (ruta Worker) | H6 (claves S3 de R2), H7 |

## Orden recomendado cuando hagas los pasos humanos

```
H3 GCP ─► infra/gcp/setup.sh ─► infra/gcp/deploy.sh ─┐
H4 Neon ─► migrate + check-extensions ───────────────┼─► bench/setup.ts (ambos) ─► preflight ─► E1 / E2 / E7 / E8
H5 Render + H9 push ─► infra/render/create.sh/deploy ┘                                  │
H6 Cloudflare ─► infra/cloudflare/setup.sh ─► E4 / E9 / E6                              ├─► cold.ts toda una noche
D-02/D-04 ─► embed-build ─► E3                                                          └─► E2b tras D-03
```

Ruta crítica: **H3 + H4 + H5 → E1.5 (búsqueda bajo importación)**. Lo demás va en paralelo.

## Reglas de medición (valen para todos los experimentos)

1. **Siempre desde Lima** (San Isidro, AS265691) y sin VPN: `preflight` lo verifica por el ASN y no deja medir si no coincide.
2. **Mismo commit en todos los objetivos**: `preflight` compara el `GIT_SHA` de `/health` con tu `git rev-parse`. Los scripts de despliegue se niegan a desplegar con cambios sin commit en `api/`.
3. **Mismo dataset**: `bench/setup.ts` deja `datasetId` en la BD y `preflight` lo compara con el manifiesto.
4. **Una corrida a la vez**: hay un candado en `results/raw/runs/.bench.lock`. Mientras corre `cold.ts` (horas) no se mide otra cosa, porque cualquier request calienta las instancias.
5. **Intercalar objetivos** (Cloud Run, Render, Render, Cloud Run…) para que la variación de la red caiga pareja sobre ambos.
6. **Calentamiento descartado y n suficiente**: n ≥ 200 por escenario en latencia caliente y p95 con IC95. Si los IC de dos candidatos se solapan, no hay diferencia demostrada.
7. **Nada se promedia al escribir**: una fila por muestra en `results/raw/*.csv`, y `bench/report.ts` genera las tablas.
8. **Frío y caliente se separan con evidencia del servidor** (`X-Instance-Seq=1` o cambio de `X-Instance-Id`, y el segmento `dbconn` de `Server-Timing`), no por intuición.
9. **Después de cada importación de prueba se deshace el lote** (rollback de lab), para que todas las corridas midan sobre la misma base de 20 000 piezas.
10. **Cada cifra de capa gratuita lleva URL oficial y fecha.** Las de este plan son del 2026-10-08.

## Datasets (F1)

| Archivo (en `data/synth/`, ignorado por git) | Uso | Comando |
|---|---|---|
| `matp-20000.xlsx` + `.manifest.json` | Base de todos los objetivos (RNF-05: 20 000 piezas) | `npm run synth -w tools -- --rows 20000 --seed 42 --out data/synth/matp-20000` |
| `import-4380.xlsx` / `.xls` | Importación sobre la base (códigos I-20001…, todo altas) | `npm run synth -w tools -- --rows 4380 --seed 7 --code-start 20001 --out data/synth/import-4380` |
| `matp-4380.xlsx` | Comparar fidelidad con el real | `--rows 4380 --seed 42 --out data/synth/matp-4380` |

Fidelidad: `npm run profile-excel -w tools -- data/synth/matp-4380.xlsx --sheet Inventario --json data/synth/matp-4380.profile.json` y luego `npm run compare-profile -w tools -- data/private/profile.json data/synth/matp-4380.profile.json`. Sin el Excel real, el perfil público está en `tools/fixtures/`.

Para el **.xls hecho con Excel** (RF-28): abre `import-4380.xlsx` en Excel → Guardar como 97-2003 → `data/synth/import-4380-excel.xls` (H8, opcional). Si no lo haces, el `.xls` de SheetJS queda como limitación.

## E1: Runtime (Cloud Run vs Render)

Despliegue: `bash infra/gcp/deploy.sh` y `bash infra/render/deploy.sh` (mismo commit). Siembra: `npx tsx bench/setup.ts --target cloudrun --file data/synth/matp-20000.xlsx` (y lo mismo con `render`).

| Paso | Comando | Qué decide |
|---|---|---|
| 1. Preflight | `npx tsx bench/preflight.ts --targets cloudrun,render` | Nada se mide si falla |
| 2. Frío real (una noche) | `npx tsx bench/cold.ts --targets cloudrun,render --interval 20 --count 30` | TTFB de `/health` en frío (runtime) y `dbconn` del primer by-code (frío de Neon), por separado |
| 3. Caliente | `npx tsx bench/latency.ts --targets cloudrun,render --scenario by-code --n 300 --warmup 30` (y `by-code-variant`, `by-code-miss`, `list`, `ficha`) | p50/p95 contra 3 s y 5 s (D-08) |
| 4. Importación por fases | `npx tsx bench/import.ts --target <t> --files data/synth/import-4380.xlsx,data/synth/import-4380.xls --repeat 3` | Parseo, COPY, clasificación, aplicación y RSS pico; .xlsx vs .xls |
| 5. **Búsqueda bajo importación** | `npx tsx bench/load.ts --target <t> --clients 10 --duration 420 --import data/synth/import-4380.xlsx --import-at 60 --mode <modo>` | **RNF-05**: p95 por fase de la importación |
| 6. CPU del login | (sale del paso 5: `cpu` en el `Server-Timing` del login) y `npx tsx bench/latency.ts --scenario ficha --user bench-consulta-01@lab.local` | Costo de scrypt con 0,1 CPU vs 1 vCPU |
| 7. Resiliencia (RNF-19) | `npx tsx bench/resilience.ts --target <t> --mode <modo> --crash-after 2` | Ningún bloque a medias; reanudación sola o con empujón |
| 8. Patrones de 2.º plano (D-05) | Paso 5 y paso 7 con cada modo (tabla abajo) | La duración por bloque con CPU estrangulada se ve en `apply_ms` |

Matriz de modos para los pasos 5 y 7 (`--mode` sobrescribe `IMPORT_MODE` sin redesplegar; la facturación se cambia con `bash infra/gcp/billing-mode.sh request|instance`):

| Runtime | Modos | Facturación |
|---|---|---|
| Render | `inline`, `worker_thread` (+ `PARSE_IN_WORKER=1`) | — |
| Cloud Run | `inline`, `cloud_tasks`, `cloud_run_job`, `after_response` (antipatrón) | por request |
| Cloud Run | `worker_thread` (+ `PARSE_IN_WORKER=1`) | por instancia |

**Criterios:** RNF-04 se cumple si el p95 de `by-code` < umbral (D-08) en caliente con 20 000 piezas. Para RNF-05, también **durante cada fase** de la importación con 10 clientes. Para RNF-19, `final_invariants_ok=1` y `after_crash_invariants_ok=1` en todos los modos.

## E2: PostgreSQL

| Paso | Comando |
|---|---|
| Filtro excluyente | `ENV_FILE=.env npm run check-extensions -w api -- --csv results/raw/e2_extensions.csv --target neon` |
| Primera consulta tras escalar a cero | `npx tsx bench/db.ts cold --db neon --wait-idle` (repetir ≥ 10 veces en distintas horas) |
| Prepared statements por el pooler | `npx tsx bench/db.ts pooler --db neon --n 200`, y por la API: redesplegar con `DB_NAMED_STATEMENTS=1` + `bench/latency.ts --scenario by-code` |
| RTT Lima→BD | `npx tsx bench/db.ts warm --db neon` |
| Consumo oficial | `npx tsx bench/neon-usage.ts snapshot --label antes-E1` … `--label despues-E1` y luego `diff` |
| E2b (tras D-03) | lo mismo con `--db alt` y `check-extensions` con `DATABASE_URL_DIRECT=$ALT_DATABASE_URL_DIRECT` |

Ficha documental (URL y fecha): almacenamiento, inactividad, tarjeta, conexiones, respaldos/PITR. Neon ya está en `DECISIONS.md` (D-03).

## E3: Vectorial (después de D-02 y D-04)

1. Configurar `EMBEDDINGS_*` (y `VECTOR_*` para la variante B) en `.env`, y redesplegar.
2. `ENV_FILE=.env npm run embed-build -w api -- --target both --batch 50`: anota la latencia por lote y los tokens.
3. Variante A: `bench/latency.ts --scenario semantic --user bench-consulta-01@lab.local --n 200` y lo mismo con `--query iter=1` (iterative scan de pgvector).
4. Variante B: `--query variant=external` (y `overfetch=3`). La columna `dropped` muestra cuántos ids descartó la API por permisos o bajas.
5. Caso de cambio: `POST /lab/pieces/:id/move` y `/delete` antes de consultar; la variante B debe seguir sin devolverlos.
6. Peso de los vectores: `bench/storage.ts --label con-embeddings` (E7).

**Criterio:** ningún resultado fuera de las colecciones del usuario ni dado de baja; latencia total (embedding + búsqueda) frente a D-08.

## E4: Worker de medios (D2) y E9: subida de fotos

`npx tsx bench/media.ts --target cloudrun --photos data/private/photos --n 50 --thumb`

- E9: subida por URL prefirmada vs por el Worker; miniatura en el Worker (Images binding: cada imagen+parámetros cuenta 1 de las 5 000 transformaciones/mes gratis, así que **una migración de más de 5 000 fotos no cabe en un mes**; la alternativa es generar las miniaturas en el cliente o con un script local).
- E4: latencia de lectura desde Lima (primera y caliente) y **7 casos que deben denegarse** (sin token, firma alterada, vencido, otra pieza, alcance de escritura, `alg:none` y S3 sin firma).
- CPU por invocación frente a los 10 ms de Free: Cloudflare → Workers → mapache-lab-media → Observability (o `npx wrangler tail`).
- Bucket sin acceso público: `infra/cloudflare/setup.sh` imprime el estado de `r2.dev` y los dominios.

## E5: Costo

- E5a: presupuesto con alertas (H3). El corte automático queda listo en `infra/billing-killswitch/` y **no se activa sin tu orden**.
- E5b: `npx tsx bench/cloudrun-usage.ts --hours 24` después de cada sesión de E1. Da vCPU-s, GiB-s, requests y bytes enviados, en unidades de capa gratuita.

## E6: Respaldo y restauración (RNF-14, exigible)

1. `npx tsx infra/backup/backup.ts` (pg_dump desde Neon → R2).
2. `npx tsx infra/backup/restore-test.ts --latest` (restauración completa en una BD vacía local, con verificación).
3. Programado: copiar `infra/backup/github-workflow-backup.yml` a `.github/workflows/` en `main` (H10).

## E7: Cuotas de BD y egress

- Almacenamiento: `npx tsx bench/storage.ts --target <t> --label base-20k`, después `POST /lab/staging/purge` y `--label sin-staging`, y luego `--label con-embeddings`.
- Egress: `npx tsx bench/egress.ts --target <t> --n 30`. Proyecta un mes con `bench/usage-model.json` (7 usuarios, 22 días; editable) frente a Cloud Run (1 GB), Render (5 GB) y Neon/Supabase (5 GB).
- Cruce con la cifra oficial: `bench/neon-usage.ts`.

Adelanto local (2026-10-08, Postgres en Docker, 20 000 piezas, vectores de 256 dims): BD de 265 MB = staging 70 + piezas 63 + vectores 49 + auditoría 41 + identificadores 19 + archivos 16.

## E8: Exportación y búsqueda por atributos

- `npx tsx bench/export.ts --target <t> --repeat 3`: CSV en streaming, .xlsx en memoria y PDF en streaming, con el RSS pico. Si la instancia se reinicia (cambia el id), la exportación completa no puede ir en línea con 512 MB.
- `bench/latency.ts --scenario attr` (tesauro con CTE recursiva), `fts`, `combined` y `list` (paginado): RF-42, RF-43, RNF-04.

## Al cerrar cada experimento

1. `npx tsx bench/report.ts results/raw/<archivo>.csv --by objetivo,metrica` → tabla en `results/RESULTS.md` con fecha, origen, configuración y comando.
2. En 3 a 5 líneas, qué cambió en la decisión.
3. Commit de `results/` (los CSV crudos sí se versionan; no contienen datos reales).
