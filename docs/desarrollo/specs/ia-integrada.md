# Especificación: la IA integrada en el trabajo diario

Estado: **aprobada para implementar** · Versión de la especificación: **1.3 (borrador: EI-06 y EI-07 por aprobar)** · Componente: `ia` (ya existe; no se crea ninguno) · Requisitos de origen: RIA-01, RIA-02

| Versión | Cambio |
|---|---|
| 0.1 | Primer borrador: EI-01 a EI-05 |
| 0.2 | Se agregan §10 (librerías y costo cero) y §11 (versionado y entregas) y las pruebas de calidad de la IA (§6) |
| 1.0 | Aprobada por el dev al iniciar la implementación (2026-11-16). Sin cambios de alcance |
| 1.1 | Ajustes al implementar EI-03 y EI-02: la ruta de indexar pide solo `piezas:editar` (`requierePermiso` admite un permiso); el umbral de EI-02 es `IA_UMBRAL_PARECIDAS` (0.5 inicial), distinto del de EI-01; EI-02 trata una pieza dada de baja como inexistente (404) para quien no puede restaurarla, igual que la ficha; EI-02 recorta por parecido sobre las `limite` más cercanas para no recorrer todo el índice; EI-03 audita con el id de la pieza como registro y la SPA no repite el pedido de indexado al reabrir la misma ficha |
| 1.2 | Calibrado con los proveedores **reales** (bge-m3 y Groq) y las 60 piezas sintéticas de la semilla: el umbral de EI-02 pasa a 0.7; EI-01 **no usa un umbral absoluto** (en una consulta escrita, un acierto puede puntuar menos que un error) sino el orden, sin mostrar el porcentaje; el modelo de Groq por defecto pasa a `openai/gpt-oss-120b` porque `llama-3.3-70b-versatile` ya no existe |
| 1.3 | Borrador. Tras probar la interfaz con IA real, EI-04 resultó de poco valor para fichas nuevas (solo lee la ficha **guardada**). Se propone EI-06 (completar la ficha desde lo que se escribe, validando la persona, con preguntas pertinentes) y EI-07 (normalización asistida de valores históricos, RF-21). Sin cambios en EI-01 a EI-05 |

## 1. Por qué

Hoy la IA es una isla. Para usarla hay que:

- entrar a un ítem de menú aparte (`Buscar por significado`);
- pegar a mano un texto en una tarjeta («Proponer datos con IA»);
- acordarse de actualizar el índice desde Configuración.

Quien cataloga no tiene por qué saber que existe. **La IA tiene que aparecer donde ya está trabajando, con el contexto que ya hay, y desaparecer sin ruido cuando no sirve.**

## 2. Principios (valen para todo lo que sigue)

| # | Principio | Qué implica |
|---|---|---|
| P1 | **Sin pegar nada, sin cambiar de pantalla** | La IA parte de lo que la pantalla ya sabe: la búsqueda escrita, la pieza abierta, lo que la ficha ya dice |
| P2 | **Propone; el humano confirma con un clic** | Nada se guarda sin un gesto. Se guarda por las rutas normales, que validan y auditan (RNF-16). No cambia |
| P3 | **Degrada en silencio** | Apagada (`IA_HABILITADA`), sin cuota o con el proveedor caído: la pantalla se ve **igual que hoy**. Sin errores ni botones muertos |
| P4 | **Se nota qué es de la IA** | Todo lo que viene de la IA lleva un distintivo (✨) y, cuando es un dato, su frase de origen |
| P5 | **Mismos permisos y misma visibilidad** | Nada que el rol no vea hoy (RF-57); cada ruta declara su permiso |
| P6 | **No rompe lo que hay** | Cambios aditivos. Las rutas y pantallas actuales siguen respondiendo hasta que se retiren a propósito |

## 3. Alcance

**Entra, en dos entregas:**

| Entrega | Id | Punto de contacto |
|---|---|---|
| 1 | EI-01 | Búsqueda unificada en Piezas |
| 1 | EI-02 | «Piezas parecidas» en la ficha |
| 1 | EI-03 | Índice que se mantiene solo |
| 2 | EI-04 | Sugerencias para los campos vacíos al editar |
| 2 | EI-05 | Aviso de posible duplicado al crear |
| 3 (propuesta) | EI-06 | Completar la ficha desde lo que se escribe, con validación y preguntas |
| 3 (propuesta) | EI-07 | Normalización asistida de valores históricos |

**No entra (queda para otra especificación, y algunos puntos necesitan al arquitecto):**

- Sugerir el término del tesauro al normalizar valores históricos (RF-21). Pide embeddings de términos: una tabla nueva.
- Ayuda en la revisión de duplicados y conflictos de la importación.
- Clasificar imágenes, generar textos de la ficha, chat o agentes.
- Cambiar de proveedor o de modelo.

## 4. Requisitos

### EI-01 · Búsqueda unificada en Piezas

**Qué.** La caja de búsqueda de Piezas (`q`) muestra, debajo de los resultados exactos, el bloque **«✨ También relacionadas por significado»**. Desaparecen el ítem de menú y el botón «Buscar por significado».

**Criterios de aceptación**

1. Con la IA habilitada y `consulta:ver`, al buscar con `q` de 3 o más caracteres se piden en paralelo la búsqueda normal y la semántica. **La normal no espera a la semántica.**
2. El bloque excluye las piezas que ya están en los resultados exactos de la página y se oculta si queda vacío.
3. **Sin umbral absoluto de relevancia:** con embeddings reales, una consulta escrita puntúa entre 0.37 y 0.62 tanto para aciertos como para errores («objetos de plata» devolvió un textil con 0.62; «máscaras usadas en danzas» acertó con 0.48). Por eso el bloque muestra las 5 más cercanas **en su orden y sin el porcentaje**, descarta solo el ruido evidente (`minimo` bajo, 0.35) y deja que la persona juzgue. El bloque se rotula como sugerencia de la IA.
4. Respeta los filtros activos de la lista (colección, estado, etc.): son las mismas condiciones de `consulta`.
5. Si la IA está apagada, falla o tarda más de lo razonable, el bloque no aparece y no hay ningún mensaje de error. La lista exacta no se altera.
6. `/piezas/significado` redirige a `/piezas?q=…` para no romper marcadores. `Marco.tsx` deja de mostrar el ítem.
7. Si hay piezas sin indexar, no se muestra ningún aviso al usuario común (EI-03 lo resuelve solo); sí lo ve quien administra en Configuración.

**Cambios.** Web: `Piezas.tsx` (bloque nuevo, que se extrae como componente), `App.tsx` (redirección), `Marco.tsx` (menú). `BusquedaSemantica.tsx` se retira. API: sin rutas nuevas; `GET /api/ia/busqueda` recibe un parámetro opcional `minimo`.

### EI-02 · «Piezas parecidas» en la ficha

**Qué.** En la ficha de una pieza, un bloque lateral con hasta 5 piezas cercanas, con miniatura y denominación. Sirve para comparar (enlaza a `/comparar`) y para detectar duplicados.

**Criterios de aceptación**

1. Usa el **vector que la pieza ya tiene**: no llama al proveedor. Funciona aunque Workers AI o Groq estén caídos.
2. Excluye la propia pieza y las dadas de baja, y aplica las condiciones y la visibilidad del rol (mismas condiciones de `consulta`). Si la pieza consultada está dada de baja, solo quien puede restaurarla (`piezas:aprobar`) la ve (sin parecidas); para los demás responde 404, como la ficha.
3. Si la pieza no tiene vector vigente, la API responde `pendiente: true` y la SPA pide indexarla (EI-03) y vuelve a consultar una sola vez. Mientras tanto el bloque no se muestra.
4. Sin resultados por encima del umbral (`IA_UMBRAL_PARECIDAS`, 0.5 de inicio, a calibrar): el bloque no se muestra. El corte se aplica sobre las `limite` más cercanas, para que el escaneo del índice se detenga pronto.
5. Un enlace «Comparar» lleva a la comparación ya existente con la pieza elegida.

**Cambios.** API: `GET /api/ia/piezas/{id}/parecidas?limite=5` (`consulta:ver`) en `ia/rutas.ts`, con su lógica en `ia/servicio.ts`. Web: `FichaPieza.tsx` y un componente nuevo en `ficha/`.

### EI-03 · El índice se mantiene solo

**Qué.** Se acaba la tarea manual de «actualizar el índice». Al guardar una pieza, la propia SPA pide que se indexe **esa** pieza.

**Criterios de aceptación**

1. Tras crear, editar o aplicar sugerencias con éxito, la SPA llama a `POST /api/ia/piezas/{id}/indice`. La llamada **no bloquea ni cambia el resultado de guardar**; si falla, se ignora en silencio.
2. La ruta indexa solo esa pieza: una llamada al proveedor, reutilizando el cálculo de texto, de huella y de firma de `indice.ts`. Si la huella no cambió, no se vuelve a pedir el vector.
3. El trabajo ocurre **dentro de la petición**, nunca después de responder (guía §1). No hay estado en variables de módulo.
4. Se audita en la misma transacción que escribe el vector, como hoy (`registrarAuditoria`, entidad `embedding_pieza`), y su prueba lo verifica.
5. Pide `piezas:editar` (la ruta declara un solo permiso), y solo indexa piezas activas. Una pieza inexistente es 404. El texto del embedding no cambia: sigue sin llevar los campos ocultos por algún rol, los datos de origen ni las condiciones de uso (RNF-18, RF-57).
6. **Se conserva** `POST /api/ia/indice` y la pantalla de Configuración, pero ya no como requisito para usar la IA: quedan como «reparación» para la primera carga masiva o para cuando cambia la firma (un rol pasa a ocultar un campo). Su texto en pantalla se reescribe en consecuencia.

**Cambios.** API: se extrae de `actualizarIndice` una función que indexa una lista de ids, la usan la ruta masiva y la nueva. Una ruta nueva en `ia/rutas.ts`. Web: llamada tras guardar en `NuevaPieza`, `EditarPieza` y `PropuestasIa`; `IndiceIa.tsx` solo cambia de texto.

### EI-04 · Sugerencias para los campos vacíos al editar

**Qué.** En la edición de la ficha, un botón **«✨ Sugerir campos vacíos»** que lee lo que la pieza **ya tiene escrito** y propone valores para los campos que están vacíos. Aceptar es un clic por campo. El cuadro de pegar texto no desaparece: queda plegado como «Desde otro texto».

**Decisión de diseño.** Es un botón y no automático al abrir, por dos razones: cuida la cuota de Groq y evita enviar texto afuera sin que el usuario lo pida.

**Criterios de aceptación**

1. La fuente es el texto libre de la propia ficha que el rol ve (descripción, observaciones y demás campos de texto largo). **Nunca** los datos de origen ni las condiciones de uso.
2. Solo propone para campos **vacíos** y visibles para el rol. No sobrescribe nada ya registrado.
3. Cada sugerencia muestra su valor, la frase de la ficha que la sustenta y la confianza. La lógica de conversión por tipo (diccionario, término, número, fecha, sí/no) es la que ya existe en `servicio.ts`.
4. Al aceptar, el valor se **rellena en el formulario**, sin guardar. El usuario revisa y guarda con el botón normal, que valida y audita.
5. El botón solo aparece si hay campos vacíos y texto de partida de al menos 40 caracteres.
6. Sin sugerencias: mensaje corto «No encontré nada nuevo en lo que ya está escrito».
7. Si la IA está apagada o falla: el botón no aparece o muestra un aviso breve y reintentable. El formulario sigue funcionando.

**Cambios.** API: `POST /api/ia/piezas/{id}/sugerencias` (`piezas:editar`, sin cuerpo), que arma el texto del lado del servidor y reutiliza `extraer`. Web: `EditarPieza.tsx` y `PropuestasIa.tsx` (se reorganiza).

### EI-05 · Aviso de posible duplicado al crear

**Qué.** En **Nueva pieza**, mientras se escribe la denominación, un aviso discreto: **«✨ Ya hay piezas parecidas»**, con enlaces. Es un aviso, nunca un bloqueo.

**Criterios de aceptación**

1. Se consulta tras una pausa de escritura (600 ms) y con al menos 8 caracteres, para no gastar cuota por cada tecla.
2. Usa `GET /api/ia/busqueda` con un umbral alto (`minimo`), así que no hay ruta nueva.
3. Muestra hasta 3 piezas, con enlace en pestaña nueva. No impide guardar y no cambia las reglas de duplicados de identificadores.
4. Si la IA está apagada o falla, no aparece nada.

**Cambios.** Web: `NuevaPieza.tsx` y un componente pequeño. API: solo el parámetro `minimo` de EI-01.

### EI-06 · Completar la ficha desde lo que se escribe, validando y con preguntas (propuesta)

**Por qué.** EI-04 solo lee la ficha **guardada**: no ayuda al registrar una pieza nueva ni con lo que se acaba de teclear, y para una ficha sin texto no hace nada. El valor real está en escribir **una vez** la descripción y que el resto del formulario se complete, **con la persona que transcribe validando cada dato**.

**Qué.** En el formulario de la ficha (registro y edición), el botón «✨ Completar campos vacíos» lee el texto de los campos de texto largo **tal como está en el formulario, guardado o no**, y propone valores solo para los campos **vacíos en el formulario**. Además puede hacer hasta 3 preguntas.

**Criterios de aceptación**

1. **Mismas garantías de EI-04:** solo campos vacíos y visibles para el rol, con la frase de origen y la confianza, sin datos de origen ni condiciones de uso, mínimo 40 caracteres de texto, y **nada se guarda**: «Usar» rellena el formulario y se guarda con el botón de siempre, que valida y audita.
2. **Valida la persona, siempre.** Lo que se usó queda en una lista «Sugeridas por la IA, por revisar», con su frase de origen, hasta guardar la ficha. Nada se aplica ni se guarda solo, y guardar nunca queda bloqueado.
3. **Preguntas pertinentes.** Hasta 3, **solo** sobre campos vacíos del formulario que el texto menciona de forma incompleta o ambigua, en español y nombrando el campo (por ejemplo: «Época: el texto dice "siglo XX"; ¿primera o segunda mitad?»). No preguntan por campos ocultos, no piden datos personales y no afirman hechos. Si el texto no da pie, **no hay preguntas**. Se contestan editando el campo en el formulario; las respuestas no se guardan aparte.
4. **No cuenta lo ya escrito en otro campo:** si el formulario ya tiene un valor, no se propone ni se pregunta por él.
5. **Sin IA o con falla,** el botón no aparece o da un aviso breve; el formulario sigue igual.
6. **Aditivo:** la ruta de EI-04 (`POST /api/ia/piezas/{id}/sugerencias`) se conserva un ciclo y después se retira. La SPA pasa a usar la nueva.
7. **Prueba de valor:** con la semilla sintética se registra una pieza nueva solo escribiendo la descripción y completando el resto con el botón.

**API.** `POST /api/ia/ficha/sugerencias` con `{ texto, vacios: [claves], piezaId? }` y respuesta `{ motor, propuestas, preguntas }`. Con `piezaId` se usa para comparar con los términos ya asignados. La ruta acepta `piezas:crear` o `piezas:editar` (se agrega una ayuda mínima en el módulo `ia`, porque `requierePermiso` admite un solo permiso). **Web:** el componente `SugerenciasDeCampos` pasa a leer el formulario, y se monta también en «Nueva pieza».

### EI-07 · Normalización asistida de valores históricos (RF-21) (propuesta)

**Por qué.** Hoy cada valor histórico sin normalizar («plata (sin normalizar)», «lana de alpaca») se asigna a un término del tesauro **a mano**, uno por uno o en lote (Vocabularios › Normalización). Es un trabajo repetitivo de las fichas importadas, y la IA no inventa nada: el término ya existe en el tesauro.

**Qué.** En esa pantalla, una columna «Sugerido por la IA» con el término que corresponde, o «ninguno parecido», con aceptar o ignorar por valor y «Aceptar las seguras» en lote. Aceptar usa la normalización existente, que valida y audita.

**Criterios de aceptación**

1. Propone **solo** términos activos del tesauro del campo (considera sinónimos). **Nunca crea términos** ni cambia el tesauro.
2. Si no hay un término equivalente, lo dice; no elige el «más parecido».
3. **Nada se aplica solo.** Cada propuesta lleva su confianza y un motivo corto; «Aceptar las seguras» solo toma las de confianza alta y muestra cuántas son antes de aplicarlas.
4. Lotes de hasta 50 valores por llamada, con el mismo plazo y reintentos que el resto de la IA.
5. Mismo permiso que la normalización actual. Sin IA, la columna no aparece y la pantalla queda igual.
6. **Prueba de valor:** con valores históricos sintéticos, normalizar un lote pasa de N clics a revisar y aceptar.

**API.** `POST /api/ia/normalizacion/sugerencias` con `{ tesauroId, valores: [texto] }`. **Web:** la pantalla `Normalizacion.tsx`.

### Criterio para sumar más funciones

Una función de IA entra solo si (a) resuelve una tarea repetitiva o una pérdida de tiempo **que ya existe en el flujo**, (b) la persona valida el resultado antes de que se guarde y (c) no obliga a abrir otra pantalla. **Descartado por ahora** por no cumplirlo o por riesgo: chat con el catálogo, generar textos para el público, y describir a partir de fotos (las fotos del museo son datos reales: requiere la autorización del museo, D-01 y RNF-18). La búsqueda en lenguaje natural que se convierte en filtros queda como candidata.


## 5. Contratos que cambian

| Ruta | Cambio | Permiso |
|---|---|---|
| `GET /api/ia/busqueda` | Nuevo parámetro opcional `minimo` (0 a 1) | `consulta:ver` |
| `GET /api/ia/piezas/{id}/parecidas` | **Nueva** | `consulta:ver` |
| `POST /api/ia/piezas/{id}/indice` | **Nueva** | `piezas:editar` |
| `POST /api/ia/piezas/{id}/sugerencias` | **Nueva** | `piezas:editar` |
| `POST /api/ia/ficha/sugerencias` (EI-06) | **Nueva** | `piezas:crear` o `piezas:editar` |
| `POST /api/ia/normalizacion/sugerencias` (EI-07) | **Nueva** | el mismo que la normalización actual |
| `POST /api/ia/piezas/{id}/extraccion` | Sin cambios | `piezas:editar` |
| `GET` y `POST /api/ia/indice` | Sin cambios de contrato | `configuracion:ver` y `configuracion:editar` |

- Los esquemas nuevos van en `esquemas/src/ia.ts`.
- **No hay migración**: `embedding_pieza` ya tiene todo lo necesario.
- Son rutas nuevas dentro del componente `ia`, bajo `/api/ia`, y todas requieren sesión. No hay rutas públicas, componentes nuevos, dependencias nuevas entre componentes ni librerías nuevas.

## 6. Pruebas (en `api/src/ia/ia.test.ts` y junto a cada pantalla)

- **EI-01:** el umbral filtra; se respetan los permisos y los ocultos del rol; sin IA, 503 y la lista normal intacta.
- **EI-02:** excluye la propia pieza y las dadas de baja; `pendiente: true` sin vector; no llama al proveedor (verificado con el proveedor simulado); respeta los ocultos.
- **EI-03:** indexa una sola pieza; no recalcula si la huella no cambió; audita en la misma transacción; el texto sigue sin llevar campos ocultos; rechaza roles sin permiso.
- **EI-04:** nunca propone para un campo lleno ni oculto; no usa datos de origen; un término sin equivalente queda como no aplicable.
- **EI-05:** el umbral alto; sin resultados no hay aviso.
- **Degradación (P3):** con la IA apagada, las pantallas de Piezas, Ficha, Edición y Nueva pieza no muestran ningún elemento de IA ni error.
- **Calidad de la IA (evals), sin librerías nuevas:** un conjunto pequeño de casos **sintéticos** en `api/test/` (textos de ejemplo con lo que se espera extraer, y consultas con la pieza que debería salir arriba), corrido con Vitest. Con el proveedor simulado corre siempre en `pnpm verificar`; con los proveedores reales se corre a mano antes de cambiar un prompt, un modelo o un umbral, y su resultado se anota en el PR. Nunca con datos del museo.
- No se debilita ninguna prueba existente. Los proveedores reales de Groq y Workers AI siguen sin cubrirse, como hoy.

## 7. Orden de implementación

1. **Entrega 1:** EI-03 (la base: el índice vivo), luego EI-02 (la más simple de ver) y luego EI-01 (donde más se nota).
2. **Entrega 2:** EI-04 y después EI-05.
3. Cada entrega es un PR hacia `dev`, con `pnpm verificar` y `/code-review`, y actualiza la fila `ia` de `guia-implementacion.md` §5 y `local.md`.

## 8. Riesgos y decisiones abiertas

| Tema | Riesgo | Cómo se maneja |
|---|---|---|
| Umbrales de similitud | Con bge-m3 real los valores no son los del proveedor simulado | **Medido (2026-11-16, semilla sintética):** entre piezas, 0.5 deja pasar el 99 % de los pares y 0.75 aísla casi solo los del mismo tipo (262 de 1770 pares, contra 270 esperados); se elige **0.7** para EI-02 (`IA_UMBRAL_PARECIDAS`). Entre consulta y pieza, el valor absoluto no discrimina: EI-01 usa el orden. La semilla repite ~10 veces cada tipo de pieza, así que **se recalibra con datos reales** cuando el museo los autorice (D-01) |
| Cuota gratuita de Workers AI y Groq | EI-03 y EI-05 aumentan las llamadas | Una llamada por pieza guardada; el debounce en EI-05; EI-02 no llama |
| Latencia de EI-03 al guardar | Otra petición después de guardar | La dispara el cliente en segundo plano; el usuario no espera |
| Datos reales (D-01, RNF-18) | Más texto sale a proveedores externos | Mismo texto que hoy y mismo apagado por omisión. **Con datos reales sigue necesitando la autorización del museo y del arquitecto**; esta especificación no la reemplaza |
| Piezas sin vector tras cambiar la firma | Un rol que pasa a ocultar un campo deja todo pendiente | EI-02 se auto-repara pieza a pieza; la reindexación masiva sigue disponible en Configuración |

## 9. Qué no cambia

El permiso de cada ruta, la auditoría en la misma transacción, el apagado por omisión, el texto de los embeddings, la visibilidad por rol, el proveedor `simulado` y que la IA nunca guarda nada por su cuenta.

## 10. Librerías y costo cero

### 10.1 Decisión: ninguna librería nueva en las entregas 1 y 2

Se evaluaron LangChain, LangGraph y el SDK de IA de Vercel. **No se agregan**, por estas razones:

| Opción | Qué aportaría | Por qué no aquí |
|---|---|---|
| **LangChain** | Cadenas de prompts, conectores a muchos proveedores, RAG | Lo que hacemos es **una llamada con salida estructurada** (extraer JSON) y **una de embeddings**. Ya están resueltas en `proveedores.ts` (~150 líneas) con reintentos, tiempo límite y plazo total. LangChain sumaría decenas de dependencias a un paquete de Lambda y a Vercel (arranque en frío, tamaño), a cambio de abstracciones que no usamos |
| **LangGraph** | Agentes con estado, ciclos y puntos de control | Choca con las reglas de plataforma (guía §1): **sin estado en variables de módulo y nada corre después de responder**, con tope de 25 s por petición. Un agente que itera o espera no cabe. Y ningún punto de contacto de EI-01 a EI-05 es un agente: son una consulta o una sugerencia |
| **SDK de IA de Vercel (`ai`)** | Salida estructurada con zod y cambio de proveedor | Es la mejor candidata, y gratuita, pero hoy no resuelve nada que falte. `zod` ya valida la respuesta (`RespuestaLlm`) y cambiar de proveedor son ~40 líneas. **Se reevalúa** si aparece un tercer proveedor o se necesita streaming de respuestas |

Además, la regla 8 de `AGENTS.md` pide consultar al arquitecto antes de sumar una librería. Al no necesitar ninguna, esta especificación **no depende de esa consulta**. Si más adelante se justifica una (por ejemplo, para una funcionalidad de agente que hoy está fuera de alcance), se propone al arquitecto, a través del dev, con una medición del tamaño del paquete y del arranque en frío.

El valor de esta especificación está en el **diseño del flujo** (dónde, cuándo y con qué contexto aparece la IA), no en el volumen de librerías. Lo que sí se reutiliza de lo que ya hay: `zod` para validar, `pg` y pgvector para similitud, `fetch` y `AbortSignal` para llamar a los proveedores, Vitest para los evals, y TanStack Query para el caché y los reintentos en la SPA.

### 10.2 Cuánto cuesta: nada, con control del consumo

| Servicio | Plan | Qué cubre | Medida de cuidado |
|---|---|---|---|
| Workers AI (embeddings bge-m3) | Gratuito: 10 000 «neuronas» por día, que se reinician a las 00:00 UTC. A ~1 075 neuronas por millón de tokens, alcanzan para millones de tokens diarios | Con 20 000 piezas de ~300 tokens, un índice completo son ~6 M de tokens. Entra en un día, y el uso normal (una pieza por edición) es mínimo | Al pasar el tope la API responde error y el sistema **degrada en silencio** (P3). No se activa el plan de pago |
| Groq (extracción) | Gratuito, con límites por minuto y por día que cambian con el tiempo | Una llamada por clic en «Sugerir campos vacíos» (EI-04), no por visita | El modelo por defecto es `openai/gpt-oss-120b` (probado con un texto sintético, junto con `gpt-oss-20b` y `qwen3.8-27b`); el catálogo de Groq cambia, y el anterior ya no existe, así que si falla con 404 hay que revisar `GROQ_MODELO`. Los límites exactos se **verifican en la consola de Groq** antes de cerrar la entrega 2 (las fuentes consultadas no coinciden). El diseño ya los tolera: reintentos con límite y 503 que no afecta al núcleo |
| Proveedor `simulado` | Local, sin red | Desarrollo y pruebas | Nunca en la nube |

Reglas de costo cero:

1. **Nunca se configura un método de pago** en Cloudflare ni en Groq para esta cuenta. Si se agota la cuota, la IA se apaga ese día; el sistema sigue.
2. **Una llamada por acción del usuario**, nunca por visita ni por tecla (EI-05 con pausa de escritura).
3. El resultado de EI-04 se guarda en el caché de la SPA mientras la ficha no cambie, para no repetir la llamada.
4. Si el museo exige correr los modelos sin servicios externos, la alternativa abierta es un modelo local (por ejemplo, vía Ollama). Es un cambio de proveedor detrás de la misma interfaz `Proveedor`, fuera de esta especificación.

## 11. Control de versiones y entregas

**Ramas** (según `CONTRIBUTING.md`): desde `dev` actualizada, `feature/ia-<tema>`. Un PR hacia `dev` por requisito, chico y revisable. Nunca push ni merge a `main`.

| PR | Rama | Contenido | Se cierra cuando |
|---|---|---|---|
| 0 | `feature/ia-integrada` | Esta especificación (solo `docs/`: el CI no corre) | El dev la aprueba |
| 1 | `feature/ia-indice-vivo` | EI-03 + sus pruebas | `pnpm verificar` en verde; el guardado sigue igual si la IA falla |
| 2 | `feature/ia-parecidas` | EI-02 | Pruebas de permisos y ocultos |
| 3 | `feature/ia-busqueda-unificada` | EI-01, redirección y menú | La lista exacta no cambia con la IA apagada |
| 4 | `feature/ia-sugerencias` | EI-04 | Evals con el proveedor simulado en verde |
| 5 | `feature/ia-duplicados` | EI-05 | Pausa de escritura y umbral probados |

**Entrega 3 (propuesta):** `feature/ia-completar-ficha` (EI-06) y `feature/ia-normalizacion` (EI-07), un PR por requisito hacia `dev`, con su `/code-review`, su prueba con IA real sobre datos sintéticos y la prueba en el navegador.

**Versionado**
- La especificación lleva su versión (0.x en borrador; **1.0 al aprobarse**) y su tabla de cambios arriba. Un cambio de alcance sube la versión y se anota en el PR que lo provoca.
- Cada PR cita el requisito (`EI-xx`) y la versión de la especificación que implementa.
- Los commits son chicos, en español y en imperativo, como «Agrega la ruta de piezas parecidas».
- Los contratos solo crecen: rutas y parámetros nuevos y opcionales, sin cambiar ni quitar los existentes. **No hay migraciones.**
- `/piezas/significado` se mantiene como redirección durante una versión antes de retirarse del todo.

**Retroceso.** Cada punto de contacto se apaga con `IA_HABILITADA` y, si hace falta, un PR que revierte solo su merge. Como no hay migraciones ni cambios de contrato, revertir no deja nada huérfano.

**Definición de terminado de cada PR:** `pnpm verificar`, `/code-review` sobre el diff, la fila `ia` de `guia-implementacion.md` §5 actualizada y, si toca la SPA, lo que el dev debe probar en el navegador.
