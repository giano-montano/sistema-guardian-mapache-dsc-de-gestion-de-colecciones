# Plan de trabajo del laboratorio

Fecha: 2026-10-01. Las marcas **[H]** son pasos humanos (ver `HUMAN_STEPS.md`) y **[D]** son decisiones del arquitecto (ver `DECISIONS.md`).

## Orden y dependencias

```
F0 Base local ──────────────┬──────────────────────────────────────────────┐
  (app, esquema, Dockerfile,│                                              │
   bench, Postgres local)   │                                              │
                            ▼                                              │
F1 Datos: perfilar Excel ─[D-01 columnas]─► anonimizar ─► sintético 10k/20k │
  [H1 Excel]                                   │                           │
                                               ▼                           │
E5a Presupuesto GCP [H3] ─► E1 Runtime (Cloud Run vs Render) ◄── E2a Neon [H4]
                             │      [H5 Render]                │
                             │                                 ▼
                             ├──► [D-05 patrón 2.º plano]   E2b BD alternativa [D-03]
                             ▼
                          E5b Egress, unidades de capa gratuita, Artifact Registry
E4 Worker de medios [H6 Cloudflare, H7 fotos]  (independiente; va en paralelo a E1)
E3 Vectorial [D-02 embeddings, D-04 servicio] (necesita F1 aprobado y E2a)
E6 Respaldo (opcional, al final)
```

Ruta crítica: **H1 + D-01 → F1 → E1 (búsqueda bajo importación)**. Mientras el Excel no esté aprobado, F0, E5a, E2a y E4 avanzan con datos 100 % sintéticos que no salen de ningún archivo real.

## F0: Base local (sin nube; no depende de nada)

- Monorepo npm con `api/`, `worker/`, `tools/` y `bench/`.
- Postgres 17 con pgvector en Docker local. Migraciones en SQL plano.
- Esquema mínimo:
  - `collection`
  - `piece`, con `source_data JSONB`, `deleted_at` y `tsvector spanish`
  - `piece_identifier`: código normalizado con índice único y `pg_trgm`
  - `import_batch` e `import_chunk`, para el estado reanudable
  - las tablas de BetterAuth
  - `user_collection_grant`
- API (Hono + BetterAuth + `pg`) con:
  - `/health`
  - `/pieces/by-code/:code`
  - `POST /imports`
  - `GET /imports/:id`
  - `/auth/*`
  - el endpoint interno `/internal/imports/:id/run`
  - instrumentación: duración por fase, `process.memoryUsage().rss` máximo, `process.cpuUsage()` por request y en el login
- Importación por fases: parseo → normalización → reconciliación en memoria → `COPY` a staging + `INSERT … ON CONFLICT` por bloque. Cada bloque es idempotente y transaccional.
- Un solo Dockerfile multi-stage para Node 22 slim. Se prueba en local con `docker run`.
- Harness de bench propio en Node (undici) que escribe el CSV crudo con el esquema común.
- **Salida:** la API corre en local y pasa una prueba de humo con datos generados al azar.

## F1: Datos (depende de H1; la anonimización depende de D-01)

1. `tools/profile-excel`: solo imprime encabezados, tipos, tasa de llenado, cardinalidad y máscaras. Con eso propongo la lista de D-01.
2. Tras tu aprobación, `tools/anonymize` escribe `data/private/anon.xlsx`. Excluye columnas, seudonimiza con un HMAC de sal local y generaliza fechas y montos.
3. `tools/synth`: genera 10 000 y 20 000 piezas desde `anon.xlsx`, con identificadores realistas que incluyen ceros a la izquierda y separadores, y escribe también la versión `.xls`.
4. El `.xls` principal conviene guardarlo **desde Excel** (H8, opcional) para probar un BIFF8 "real". La alternativa es generarlo con SheetJS.

## E5a: Guardarraíles antes de desplegar nada en GCP (depende de H3)

- Presupuesto con alertas al 1 %, 10 % y 50 % (paso humano).
- Yo dejo listo en `infra/billing-killswitch/` el patrón oficial: alerta → Pub/Sub → función que desvincula el billing. **No lo activo sin tu orden.** Documento qué se pierde.
- Artifact Registry con una política de limpieza desde su creación (conservar las N imágenes más recientes).

## E2a: Neon (depende de H2 y H4)

- Filtro de extensiones (script SQL). Aplica también a la alternativa.
- Primera consulta tras escalar a cero, desde Lima y desde la región del runtime: conexión + `SELECT 1` y consulta real.
- Pooler en modo transacción: prepared statements con nombre a través del pooler vs conexión directa. Registro errores y latencia.
- Horas de cómputo: lectura de la API de consumo de Neon, proyectada con el patrón del museo (horario laboral, 5 días).
- Ficha de documentación oficial con URL y fecha: almacenamiento, inactividad, tarjeta, conexiones, backups/PITR.

## E1: Runtime (depende de F0, F1, E5a y E2a; H3 y H5)

1. Despliegue idéntico: Cloud Run (us-east4, según D-06) y Render (Virginia).
2. Cold start real: un request cada ≥ 20 min, programado desde tu máquina. Mido TTFB de `/health` y de `/pieces/by-code` (frío de runtime + frío de BD por separado).
3. p50 y p95 de búsqueda por código en caliente con 10 000 y 20 000 piezas.
4. Importación de ~4 000 filas por fases, con .xlsx y .xls.
5. **Búsqueda bajo importación** con 10 clientes concurrentes. Es el experimento principal.
6. Pico de RSS y CPU del proceso. Costo de CPU del login con el hash por defecto de BetterAuth.
7. Resiliencia: `kill` o reinicio a mitad del lote, y luego verificar que no quedan filas huérfanas y que el lote se reanuda.
8. Patrones de segundo plano:
   - en Render, `worker_threads`;
   - en Cloud Run, (a) Cloud Tasks hacia un endpoint interno y (b) Cloud Run Jobs, y además (c) facturación por instancia si la capa gratuita la cubre.
   - Para cada patrón mido si la CPU se mantiene: duración por bloque antes y después de responder. También verifico en la doc oficial el deadline de Cloud Tasks y el timeout de Cloud Run.

## E5b: Consumo (en paralelo y al final de E1)

- Bytes por respuesta con compresión y sin ella, proyectados a 7 usuarios por mes.
- Consumo en **unidades de capa gratuita** (vCPU-s, GiB-s, requests, GiB de egress) tomado de Cloud Monitoring, no de la factura.

## E2b: BD alternativa (depende de D-03)

Repite sobre la alternativa, con el mismo runtime y la misma región:
- filtro de extensiones;
- primera consulta tras inactividad;
- pooler;
- p95 de búsqueda;
- duración de la importación.

## E4: Worker de medios (depende de H6 y H7; independiente del resto)

- R2 privado, Worker con binding y verificación HMAC (Web Crypto) sin BD, y la API emitiendo el token.
- CPU por invocación (`wrangler tail` / analytics) contra el límite Free.
- Latencia desde Lima.
- 403 si el token está vencido, alterado o es de otra colección.
- Verificar que el bucket no tiene acceso público (`r2.dev` desactivado y sin dominio público).

## E3: Vectorial (depende de F1 aprobado, D-02, D-04 y E2a)

1. Presento 2 o 3 proveedores de embeddings con su tradeoff y **espero D-02**.
2. El texto a embeber sale solo de campos descriptivos visibles.
3. Variante A, pgvector: MB de vectores + índice con 20 000 piezas, latencia (embedding + búsqueda) y filtro por colección con join.
4. Variante B, servicio aparte: devuelve solo ids, la API reaplica autorización y bajas, y el índice se regenera desde Postgres. Mido la latencia y el caso de una pieza que cambia de colección o se da de baja.
5. Vectorize: solo si cabe en 5 M de dimensiones. Con 20 000 piezas exige ≤ 250 dimensiones; con las ~4 000 reales caben 768.

## E6: Respaldo (opcional)

`pg_dump` desde GitHub Actions (cron) hacia R2, más una restauración completa en una BD vacía, midiendo duración y tamaño.
