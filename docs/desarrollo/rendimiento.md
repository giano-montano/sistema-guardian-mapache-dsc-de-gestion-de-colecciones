# Rendimiento de la búsqueda (RNF-04)

**El requisito:** una búsqueda responde en menos de 3 s con 20 000 piezas (ERS v3, D-27), y los listados se paginan. El catálogo de requisitos todavía dice 5 s con 10 000 piezas: se mide contra lo más estricto.

**Cómo se mide:** `pnpm --filter @matp/api medir-consulta`, con Docker encendido (`pnpm db:up`).
- El script rehace la BD `matp_rendimiento` y carga 20 000 piezas **sintéticas**: código I, colección, ubicación, autor, descripción, estado de conservación y un término de un tesauro de dos niveles.
- Corre cada búsqueda 5 veces con el mismo código que la ruta (`consulta/servicio.ts`). Mide la consulta a la BD sin el HTTP.
- Termina con error si alguna pasa de 3 s.

Otra cantidad: `--piezas=N`.

## Última medición

2026-11-02: PostgreSQL 18.6 en Docker Desktop (Windows 11, laptop de desarrollo) y Node 24. En AWS (RDS) o en Neon los tiempos cambian: hay que repetir la medición allí antes de cerrar RNF-04.

| Búsqueda | Resultados | Mediana (ms) | Máximo (ms) |
|---|---:|---:|---:|
| Sin filtros, primera página | 20 000 | 24 | 37 |
| Sin filtros, última página | 20 000 | 25 | 31 |
| Código exacto en otro formato (RF-41) | 1 | 6 | 8 |
| Texto en denominación o descripción | 2 857 | 17 | 23 |
| Término genérico con sus específicos (RF-42) | 2 000 | 25 | 29 |
| Colección con subcolecciones | 2 000 | 15 | 18 |
| Ubicación con sus dependientes | 4 000 | 19 | 21 |
| Autor contiene (texto sin índice) | 440 | 69 | 76 |
| Combinados: colección, ubicación, término y autor (RF-43) | 440 | 73 | 83 |
| Incompletas | 0 | 85 | 122 |

**Lo que dejó la medición:**
- **La página se arma antes que sus columnas.** Con las columnas calculadas en la misma consulta, la última página tardaba 1,5 s: las subconsultas de cada fila corrían también para las filas que salta el `offset`.
- **Los filtros por texto de un campo no tienen índice** (recorren `pieza.valores`). Con 20 000 piezas tardan menos de 0,1 s, así que no hace falta uno.
