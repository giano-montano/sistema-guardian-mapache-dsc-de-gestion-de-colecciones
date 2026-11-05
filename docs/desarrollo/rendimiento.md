# Rendimiento de la búsqueda (RNF-04)

**El requisito:** una búsqueda responde en menos de 3 s con 20 000 piezas (ERS v3, D-27), y los listados se paginan. El catálogo de requisitos todavía dice 5 s con 10 000 piezas: se mide contra lo más estricto.

**Cómo se mide:** `pnpm --filter @matp/api medir-consulta`, con Docker encendido (`pnpm db:up`).
- El script rehace la BD `matp_rendimiento` y carga 20 000 piezas **sintéticas**: código I, colección, ubicación, autor, descripción, estado de conservación y un término de un tesauro de dos niveles. El autor y la técnica son obligatorios, y al 10 % le falta el autor.
- Corre cada búsqueda 5 veces con el mismo código que la ruta (`consulta/servicio.ts`). Mide la consulta a la BD sin el HTTP.
- Termina con error si alguna pasa de 3 s.

Otra cantidad: `--piezas=N`.

## Última medición

2026-11-02: PostgreSQL 18.6 en Docker Desktop (Windows 11, laptop de desarrollo) y Node 24. En AWS (RDS) o en Neon los tiempos cambian: hay que repetir la medición allí antes de cerrar RNF-04.

| Búsqueda | Resultados | Mediana (ms) | Máximo (ms) |
|---|---:|---:|---:|
| Sin filtros, primera página | 20 000 | 22 | 33 |
| Sin filtros, última página | 20 000 | 17 | 19 |
| Código exacto en otro formato (RF-41) | 1 | 4 | 6 |
| Texto en denominación o descripción | 2 857 | 13 | 18 |
| Término genérico con sus específicos (RF-42) | 2 000 | 20 | 22 |
| Colección con subcolecciones | 2 000 | 10 | 13 |
| Ubicación con sus dependientes | 4 000 | 13 | 14 |
| Autor contiene (texto sin índice) | 400 | 57 | 61 |
| Combinados: colección, ubicación, término y autor (RF-43) | 0 | 73 | 79 |
| Incompletas, con autor y técnica obligatorios | 2 000 | 1 001 | 1 323 |

**Lo que dejó la medición:**
- **La página se arma antes que sus columnas.** Con las columnas calculadas en la misma consulta, la última página tardaba 1,5 s: las subconsultas de cada fila corrían también para las filas que salta el `offset`.
- **«Incompletas» es la más lenta:** evalúa la vista `pieza_faltante` para cada pieza. Cumple, pero es la primera que pasaría de 3 s si crecen los campos obligatorios (P-01) o en una BD más lenta. Si hace falta, el arreglo es guardar la marca de incompleta en `pieza`.
- **Los filtros por texto de un campo no tienen índice** (recorren `pieza.valores`). Con 20 000 piezas tardan menos de 0,1 s, así que no hace falta uno.

# Rendimiento de la importación (RNF-05, guía §1)

**El requisito:** cada paso de la importación corre en un request, así que tiene que quedar muy por debajo de los 300 s de Vercel. Aplicar un lote grande se reparte en varias llamadas de unos 20 s.

**Cómo se mide:** `pnpm --filter @matp/api medir-importacion`. Rehace la BD `matp_importacion`, genera un Excel **sintético** de 20 000 filas con los encabezados del perfil público del lab y lo importa con la plantilla «Inventario MATP». Después importa el mismo archivo otra vez, para medir la reconciliación contra 20 000 piezas existentes. Otra cantidad: `--filas=N`.

## Última medición

2026-11-02, en la misma máquina que la búsqueda.

| Paso | Tiempo (s) |
|---|---:|
| Leer el Excel (worker_thread) | 8,0 |
| Crear el lote | 1,3 |
| Procesar y clasificar | 9,3 |
| Procesar y clasificar contra el catálogo (20 000 actualizaciones) | 11,2 |
| Aplicar: la más larga de 33 llamadas | 27,8 |
| Aplicar: total | 767,8 |

**Lo que dejó la medición:**
- **Sin `analyze` antes de clasificar, la clasificación contra el catálogo pasaba de los 30 s del `statement_timeout`**: el planificador elegía *nested loops* porque no sabía que las tablas acababan de recibir miles de filas. Con `analyze`, tarda 11 s con 20 000 filas.
- **Aplicar va a unas 26 filas por segundo**: un inventario de 20 000 piezas tarda unos 13 minutos, en llamadas de menos de 30 s que la pantalla encadena. Cada fila pasa por `crearPieza` con todas sus validaciones y su auditoría. Si hiciera falta más velocidad, el siguiente paso es validar y escribir el bloque entero por conjuntos en vez de fila por fila.

# Rendimiento de la exportación (RF-48, RF-49)

2026-11-02, con las 20 000 piezas sintéticas de `matp_importacion` (medición hecha a mano con las mismas funciones que las rutas; RSS es el pico del proceso).

| Exportación | Tiempo (s) | Tamaño (MB) | RSS (MB) |
|---|---:|---:|---:|
| Catálogo completo, CSV | 3,6 | 4,0 | 120 |
| Catálogo completo, Excel | 7,5 | 6,6 | 572 |
| Inventario, PDF | 5,4 | 0,4 | 335 |

**Lo que dejó la medición:**
- **El CSV sale por bloques de 1 000 piezas:** la memoria no depende del tamaño del catálogo. Es el formato recomendado para el respaldo.
- **El Excel completo se arma en memoria** (SheetJS no escribe .xlsx por partes) y su pico ronda los 570 MB: necesita una función con 1 GB o más. Se envía en streaming, porque pasa de los 4,5 MB que Vercel corta en una respuesta normal.
