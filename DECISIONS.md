# Decisiones

## Decisiones abiertas: las toma el arquitecto

| ID | Decisión | Estado | Bloquea |
|---|---|---|---|
| D-07 | Cuenta de Google para GCP (PUCP vs personal) | **Necesito tu respuesta**: la prueba gratuita terminó | H3, E1, E5 |
| D-01 | Columnas del Excel a excluir o anonimizar | **Propuesta lista** (abajo), espera tu aprobación | F1, E1 (import), E3 |
| D-02 | Proveedor de embeddings | Presentaré 2 o 3 opciones al iniciar E3 | E3 |
| D-03 | Proveedor de BD alternativo | Presentaré opciones al cerrar E2a | E2b |
| D-04 | Servicio vectorial aparte | Presentaré opciones en E3 | E3-B |
| D-05 | Patrón de segundo plano en Cloud Run | Se decide con los datos de E1 | Cierre de E1 |

### D-07: Cuenta de Google para GCP

**Hechos** (doc oficial <https://docs.cloud.google.com/free/docs/free-cloud-features>, actualizada el 2026-09-24, consultada el 2026-10-01):

- La capa gratuita exige una cuenta de facturación *"either a Paid billing account or Free Trial billing account, [...] active and in good standing"*. Con la prueba vencida, la cuenta no califica. **No hay forma de usar Cloud Run sin una cuenta pagada (o una prueba vigente) con un medio de pago registrado.** Es un dato para RNF-13: Cloud Run "gratis" exige tarjeta y deja expuesto a cobros por exceso.
- Al terminar la prueba hay *"a 30-day grace period"*. Después, *"your Free Trial resources are permanently deleted"* si no se pasa a cuenta pagada.
- Para la prueba: *"You've never been a paying user [...] You haven't previously signed up for the Free Trial."* Ya la usaste, así que otra cuenta tuya no debería pedir una segunda prueba.

| Opción | Tradeoff |
|---|---|
| A. Activar la cuenta completa en la cuenta **PUCP** | Es la ruta más corta: el botón **Activar** en Facturación → Descripción general. Pero es una cuenta de una organización (`pucp.edu.pe`): sus políticas de organización pueden bloquear justo lo que el lab necesita. En particular, la política *Domain restricted sharing* impide dar `allUsers` como invoker, y sin eso Cloud Run no puede ser público. También pueden limitar regiones o la creación de cuentas de facturación (podría explicar el error que viste). Además, el proyecto muere con tu cuenta de estudiante. |
| B. Cuenta **personal** de Gmail con cuenta de facturación **pagada** desde el inicio (sin pedir otra prueba) | No hay políticas de terceros y la cuenta es tuya y estable. Pide tarjeta y queda expuesta a cobros por exceso, igual que A. Por eso el presupuesto y, si lo decides, el corte automático de E5 importan desde el día 1. |

Mi lectura favorece B por el riesgo de que las políticas de organización bloqueen `allUsers`, pero la decisión es tuya. Si eliges A, lo primero que hago tras `gcloud auth login` es listar las políticas de organización que aplican al proyecto y te digo si alguna bloquea el lab.

### D-01: Columnas del Excel (propuesta)

**Fuente:** hoja `Inventario` con 4 380 filas y 46 columnas (A–AT). El perfil se obtuvo sin imprimir valores con `npm run profile-excel -w tools -- "<archivo>" --sheet Inventario --header-row 1` (2026-10-01). Las otras hojas (`AJB`, `Errores identificados`, `Errores pendientes`) quedan fuera del lab.

**Principio:** **todo lo que sale de tu máquina sale de `anon.xlsx`**, y eso incluye Neon, la BD alternativa, los runtimes, los embeddings y el servicio vectorial. El Excel original solo lo lee el anonimizador local. Las pruebas de importación de E1 usan `anon.xlsx`, que tiene la misma forma: mismas columnas, tipos, celdas mixtas y errores de formato.

**1. Seudonimizar** (token estable por HMAC con sal local; se conservan la cardinalidad y la estructura):

| Col. | Encabezado | Señal en el perfil | Reemplazo |
|---|---|---|---|
| AI | Nombre del registrador | 10 personas, `nombre_propio`=100 % | `Registrador 01…10` |
| AK | Nombre del fotógrafo | 8 personas | `Fotógrafo 01…08` |
| AM | Datos de registro anterior (nombre y fecha) | Máscara `AAA`×2954: **iniciales de personas** | Iniciales sintéticas estables (`QXZ`…) |
| K | Autor / Atribuido / Firmado | 170 valores con nombres propios (artesanos) | `Autor 001…170`. **Alternativa:** conservarlo, ver la pregunta 1 |
| H | Nombre de la Colección | 8 valores, posiblemente nombres de personas (coleccionistas) | `Colección A…H`. Se conserva la relación pieza → colección, que E3 necesita para los permisos |

**2. Reemplazar por texto sintético** (texto libre que no se puede anonimizar con garantías):

| Col. | Encabezado | Señal | Reemplazo |
|---|---|---|---|
| AT | Observaciones | 90 % lleno, `nombre_propio`=3166, `moneda`=183, `tratamiento`=9: probablemente nombres y **montos (valorización)** | Texto genérico con la misma distribución de longitudes. Nunca se embebe |

**3. Seudonimizar como "campos ocultos"** (no son datos personales de individuos, pero son sensibles para la seguridad del museo; sirven para probar RF-57, que dice que estos campos no se filtran en la búsqueda):

| Col. | Encabezado | Señal | Reemplazo |
|---|---|---|---|
| AO | Nombre de propietario | 2 valores, máscara compatible con una institución | `Propietario 1…2` |
| AP | Dirección de propietario | 4 direcciones | `Dirección P1…P4` |
| AQ, AR | Nombre y dirección de localización (inmueble) | 3 valores | `Inmueble 1…3` / `Dirección I1…I3` |
| AS | Ubicación en inmueble | 36 ubicaciones internas (depósito, nivel) | `Ubicación 01…36` |

**4. Texto descriptivo: se conserva, pero con revisión antes de enviarlo a embeddings:**

| Col. | Encabezado | Señal |
|---|---|---|
| AB, AC, AD | Descripción, Descripción del bien, Descripción de decoración | `tratamiento`≈1, `moneda`≈1–2 y `nombre_propio` en ~285 celdas (probablemente topónimos o advocaciones, pero no lo puedo ver) |

Propongo esto: `tools/flag-review` escribe en `data/private/revision.xlsx` **solo las celdas con señales**, y **tú las revisas en Excel** (yo no las veo). Lo que marques se redacta y luego aplico reglas automáticas: `Sr./Sra. + Nombre` → `[persona]` y montos → `[monto]`.

**5. Conservar tal cual** (descriptivos, códigos o fechas, sin datos personales):

- A, B (N° Inventario, el identificador principal `A-99999`, con 11 celdas que traen texto multilínea extra)
- C, D, E, F (Código PUCP: numérico en 746 filas, **pierde ceros a la izquierda**, un caso de prueba útil), G
- I (Forma de adquisición, 4 categorías), J (fechas mixtas: 3 657 Date + 123 texto `99-aaa.-9999`)
- L, M, N, O, P, Q, R
- S–W (medidas mixtas número/texto)
- X–AA, AE–AH
- AJ, AL (fechas)
- AN (tipo de propietario, 1 valor)

**Texto a embeber (E3), propuesto:** Q, P, R, X, Z, AA, AC (revisado), L, M y H (seudónimo). Se excluyen K, AT, AO–AS y AI–AM.

**Preguntas para cerrar D-01:**

1. ¿K (Autor / artesano) se seudonimiza o se conserva? Conservarlo da búsquedas realistas por artista, pero son nombres de personas reales que irían a Neon y al proveedor de embeddings.
2. ¿Apruebas el flujo de revisión manual de las ~290 celdas de descripción con señales?
3. ¿Conservo I (Forma de adquisición) tal cual? Son 4 categorías y no incluyen al donante.

## Decisiones cerradas por el arquitecto

| ID | Decisión | Fecha | Elegido |
|---|---|---|---|
| D-06 | Región | 2026-10-01 | **A. N. Virginia**: Neon `aws-us-east-1`, Cloud Run `us-east4`, Render Virginia |

### D-06: Región (cerrada, se conserva la evidencia)

La regla es co-ubicar los runtimes con la BD, no con los usuarios. Render Free solo ofrece regiones en EE. UU., Europa y Asia (por verificar en la doc oficial, en E1), así que **una región sudamericana deja a Render lejos de la BD** y la comparación con Cloud Run pierde validez.

**Evidencia** (2026-10-01, desde Lima, San Isidro, AS265691): tiempo de conexión TCP a endpoints regionales de AWS, n=15 por región. Datos crudos en `results/raw/e0_rtt_lima_aws.csv`; para reproducir, `bash bench/rtt-aws.sh`.

| Región AWS | p50 | mín | máx |
|---|---|---|---|
| sa-east-1 (São Paulo) | 110 ms | 87 ms | 145 ms |
| us-east-1 (N. Virginia) | 124 ms | 106 ms | 199 ms |
| us-east-2 (Ohio) | 134 ms | 116 ms | 181 ms |
| us-west-2 (Oregón) | 156 ms | 144 ms | 233 ms |

| Opción | BD | Cloud Run | Render | Tradeoff |
|---|---|---|---|---|
| **A. N. Virginia** | Neon `aws-us-east-1` | `us-east4` | Virginia | Los tres co-ubicados: comparación justa. Unos 14 ms más de RTT que São Paulo, irrelevante frente a 5 s. El egress gratuito de Cloud Run es de 1 GB/mes **desde** Norteamérica (doc oficial, ver D-07), así que us-east4 → Perú sí lo consume. |
| B. São Paulo | Neon `aws-sa-east-1` | `southamerica-east1` | Virginia (no hay SA) | Mejor RTT para Cloud Run, pero Render queda a unos 120 ms de la BD por consulta y la comparación queda sesgada. Hay que verificar el nivel de precio de la región. |
| C. Ohio | Neon `aws-us-east-2` | `us-east5` | Ohio | Igual de justa que A, pero con peor RTT que A. No veo motivo para elegirla. |

**Corrección al enunciado del lab:** el prompt decía "1 GiB/mes hacia Norteamérica". La doc oficial dice *"1 GB of outbound data transfer from North America per month"* (<https://docs.cloud.google.com/free/docs/free-cloud-features>, actualizada el 2026-09-24, consultada el 2026-10-01). Cuenta el origen, no el destino. Esto refuerza la opción A: una región en São Paulo no tendría ese GB gratis.

## Decisiones de implementación del lab: las toma el agente (una línea cada una)

- 2026-10-01: Node 22 LTS y TypeScript con `tsx` en dev y `tsc` en build. Monorepo con npm workspaces.
- 2026-10-01: framework HTTP **Hono** (`@hono/node-server`). Es liviano, tiene un handler oficial de BetterAuth y middleware de compresión.
- 2026-10-01: driver **`pg`** (node-postgres). BetterAuth acepta su `Pool` directamente, se usa `pg-copy-streams` para `COPY` y los prepared statements con nombre son explícitos, lo que sirve para probar el pooler.
- 2026-10-01: sin ORM. SQL plano con migraciones numeradas y un runner propio de unas 30 líneas.
- 2026-10-01: Excel con **SheetJS CE desde su CDN oficial** (`cdn.sheetjs.com`), versión 0.20.3 fijada. Lee .xlsx y .xls (BIFF8). El paquete `xlsx` de npm está congelado en 0.18.5 y tiene avisos de seguridad, así que no se usa.
- 2026-10-01: carga con un harness propio en Node (undici). No hay que instalar nada en tu máquina y escribe el CSV crudo con el esquema común. Se descartó k6 porque requiere instalación aparte en Windows.
- 2026-10-01: Postgres local en Docker con la imagen `pgvector/pgvector:pg17`.
- 2026-10-01: token de medios **JWT HS256** firmado con `jose` en la API y verificado con Web Crypto en el Worker. Los claims son `sub` (pieza), `col` (colección), `exp` y `scope`.
- 2026-10-01: CSV crudo con columnas comunes: `fecha_utc, experimento, objetivo, region, config, metrica, muestra, valor, unidad, comando`. La excepción es E0, que ya tenía su propio formato.
