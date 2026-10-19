# Decisiones de arquitectura del producto

Registro de las decisiones del diseño del producto, desde el 2026-10-19.

Las decisiones del laboratorio ya están cerradas y no se reabren aquí: D-01 a D-14 (stack, proveedores, región, frontend, respaldo) y P-01 a P-07 (preguntas al arquitecto y a la institución). Están en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md), y su resumen, en la sección 6 de [`informe-laboratorio.md`](informe-laboratorio.md). Si una decisión nueva obliga a reabrir alguna, se anota aquí con la evidencia y la decide el arquitecto.

La numeración sigue la del lab: **la próxima es D-15**.

## Índice

| ID | Tema | Estado |
|---|---|---|
| — | — | — |

## Formato

Cada decisión lleva su propia sección:

```markdown
### D-xx: Título (estado, fecha)

- **Contexto:** qué la obliga y qué requisitos toca (RF/RNF).
- **Decisión:** lo elegido, en una o dos líneas.
- **Alternativas:** lo descartado y por qué.
- **Consecuencias:** qué cambia en el modelo C4 o en el código.
- **Se reabre si:** una condición medible.
```

Estados: *propuesta*, *cerrada* (con el visto bueno del arquitecto), *reemplazada por D-yy*.
