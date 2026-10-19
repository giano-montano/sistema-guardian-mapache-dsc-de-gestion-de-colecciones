# Decisiones de arquitectura del producto

Registro de las decisiones del diseño del producto, desde el 2026-10-19.

Las decisiones del laboratorio ya están cerradas y no se reabren aquí: D-01 a D-14 (stack, proveedores, región, frontend, respaldo) y P-01 a P-07 (preguntas al arquitecto y a la institución). Están en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md), y su resumen, en la sección 6 de [`informe-laboratorio.md`](informe-laboratorio.md). Si una decisión nueva obliga a reabrir alguna, se anota aquí con la evidencia y la decide el arquitecto.

La numeración sigue la del lab: **la próxima es D-15**.

## Índice

| ID | Tema | Estado |
|---|---|---|
| [D-15](#d-15-framework-de-la-spa-react-con-vite-cerrada-2026-10-19) | Framework de la SPA | Cerrada |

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

## Decisiones

### D-15: Framework de la SPA: React con Vite (cerrada, 2026-10-19)

- **Contexto:** D-13 fija que la SPA es estática y va en el mismo proyecto y origen que la API, sin un proceso propio. Faltaba elegir con qué se construye. Toca RNF-01, RNF-02 y RNF-03.
- **Decisión:** React con Vite y TypeScript, compilado a estáticos (`dist/`) que se copian a `.vercel/output/static` en el mismo empaquetado de la API.
- **Alternativas:** Next.js con `output: 'export'`. Se descarta por tres motivos:
  - el export estático exige conocer las rutas dinámicas al compilar (`generateStaticParams`), y la ficha de cada pieza (`/piezas/:id`, hasta 20 000 y cambiantes) no se puede pre-generar;
  - deshabilita lo que justifica usar Next: SSR, middleware, route handlers, la optimización de imágenes por defecto y las server actions;
  - la API ya usa un empaquetado propio con la Build Output API, porque la detección de framework de Vercel no sirve con este repo (informe 5.1). El `dist/` de Vite se copia sin integración especial, y en el plan B lo sirve Hono con `serveStatic`.
- **Consecuencias:** en el modelo C4, la SPA pasa a "React, Vite, TypeScript", con el código en `web/`. Todo el enrutamiento es del cliente, y Vercel reescribe las rutas que no son `/api/*` ni un archivo hacia `index.html`.
- **Se reabre si:** hace falta renderizar en el servidor (por ejemplo, páginas públicas indexables), lo que contradiría D-13.
