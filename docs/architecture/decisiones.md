# Decisiones de arquitectura del producto

Registro de las decisiones del diseño del producto, desde el 2026-10-19.

Las decisiones del laboratorio ya están cerradas y no se reabren aquí: D-01 a D-14 (stack, proveedores, región, frontend, respaldo) y P-01 a P-07 (preguntas al arquitecto y a la institución). Están en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md), y su resumen, en la sección 6 de [`informe-laboratorio.md`](informe-laboratorio.md). Si una decisión nueva obliga a reabrir alguna, se anota aquí con la evidencia y la decide el arquitecto.

La numeración sigue la del lab: **la próxima es D-15**.

## Índice

| ID | Tema | Estado |
|---|---|---|
| [D-15](#d-15-framework-de-la-spa-react-con-vite-cerrada-2026-10-19) | Framework de la SPA | Cerrada |
| [D-16](#d-16-componentes-de-la-api-por-responsabilidad-cerrada-2026-10-19) | Componentes de la API | Cerrada |
| [D-17](#d-17-auditoría-escrita-por-la-aplicación-cerrada-2026-10-19) | Auditoría de cambios | Cerrada |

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

### D-16: Componentes de la API por responsabilidad (cerrada, 2026-10-19)

- **Contexto:** el nivel 3 del C4 divide la API en módulos. La ERS agrupa los RF en siete módulos (M1 a M7), pero varios mecanismos que impone la infraestructura los cortan: los tokens y las URL prefirmadas de medios (informe 5.5), la importación con lease y retoma (5.3), la exportación en streaming (5.4) y la IA desacoplada que pide RNF-16.
- **Decisión:** 12 componentes, cada uno una carpeta de `api/src/` con sus rutas, su lógica y su SQL:
  - `http`: monta las rutas, valida la sesión y arma la política del usuario;
  - `autenticacion`, `acceso`, `configuracion`, `vocabularios`, `piezas`, `adjuntos`, `importacion`, `consulta`, `reportes` y `auditoria`;
  - `ia`, `#fuera-del-nucleo`.

  Cada RF de la ERS está en un solo componente (metadato `requisitos` en `c4/model/componentes-api.c4`). M3 (estado y ubicación) entra en `piezas`, porque son campos de la ficha con historial. `http` arma la política (acciones, colecciones y campos visibles) con `acceso`, y cada componente la aplica en su propio SQL (RNF-08).
- **Alternativas:** un componente por módulo de la ERS, más `http` y auditoría (9 componentes). Traza 1:1 con los CU, pero esconde en M1 y M5 los mecanismos que la infraestructura obliga a resolver aparte, y las vistas dinámicas quedarían apuntando a módulos grandes.
- **Consecuencias:** el nivel 3 tiene dos vistas, `componentes-api` (dependencias entre componentes) y `componentes-api-datos` (qué toca la BD, el bucket y la IA), porque juntas suman unas 40 flechas. El componente de IA consume el núcleo sin cambiar sus tablas ni sus reglas: guarda sus propios vectores y filtra con la consulta del núcleo.
- **Se reabre si:** un componente concentra tanto que hay que partirlo (por ejemplo, `piezas`, con 19 RF), o si dos componentes se acoplan tanto que conviene unirlos.

### D-17: Auditoría escrita por la aplicación (cerrada, 2026-10-19)

- **Contexto:** RNF-11 pide registrar, en cada operación crítica, usuario, fecha y hora, registro, operación, valor anterior y valor nuevo, sin que los usuarios funcionales puedan editarlo. RNF-10 pide que toda edición o carga sea trazable.
- **Decisión:** cada componente que escribe llama a `auditoria` dentro de su misma transacción, como en el lab. La importación agrupa sus registros por lote (`batch_id`).
- **Alternativas:** triggers por sentencia con tablas de transición en la BD. Capturan todo cambio sin depender de que el código se acuerde, pero ponen lógica en la BD (con funciones de esquema calificado para no romper `pg_restore`, informe 5.2) y suman filas en cada carga, sin medir. Decidió el arquitecto.
- **Consecuencias:** seis flechas hacia `auditoria` en el C4 (acceso, configuración, vocabularios, piezas, adjuntos e importación). **Riesgo que hay que cubrir en el código:** una ruta nueva que escriba sin auditar incumple RNF-11 en silencio. Conviene una prueba que recorra las operaciones de escritura y verifique que cada una deja su registro. En el lab, `audit_log` ocupó 41 MB con la carga inicial, de 1 GB de Neon (informe 5.2).
- **Se reabre si:** aparece un cambio sin auditar en las pruebas o en producción, o si `audit_log` amenaza la cuota de 1 GB de Neon.
