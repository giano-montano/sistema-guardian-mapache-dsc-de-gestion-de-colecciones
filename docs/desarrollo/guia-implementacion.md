# Guía de implementación

Reglas e indicaciones para el código que no son decisiones de arquitectura: cómo se cumplen las decisiones en la práctica. Las decisiones están en `docs/architecture/` (D-xx, A-xx y G-xx). Esta guía dice cómo escribir el código para respetarlas.

## 1. Reglas que el código cumple siempre

El código es uno solo para las dos arquitecturas (D-24). Hoy corre en AWS, que es **más permisiva** que la gratuita: algo que funciona en Lambda puede fallar en Vercel o en Neon. Por eso se programa contra las reglas de la gratuita. Las fuentes completas son la tabla 6.4 del informe del lab, la sección 5 de `aws-academico/plataforma.md` y la sección 3 de `gratuita/transicion-desde-aws.md`.

| Regla | Por qué | Cómo se cumple |
|---|---|---|
| Ningún archivo pasa por la API | Vercel corta los cuerpos de más de 4,5 MB | Subida y lectura con URL prefirmada (A-03). La API ya rechaza los cuerpos de más de 4,5 MB en todos los entornos |
| Una respuesta que puede pasar de 1 MB va en streaming | El mismo límite de 4,5 MB, en la respuesta | Reportes y exportación con `stream` de Hono. Pruébalo con 20 000 piezas |
| Nada se ejecuta después de responder | Lambda y Vercel congelan la instancia al responder | Todo con `await`. ESLint marca las promesas sueltas (`no-floating-promises`) |
| Nada «al arrancar», ni estado en memoria entre requests | No hay proceso de larga vida, y en Vercel una instancia atiende varios requests a la vez | El estado va en la BD. Lo de cada request, en `c.var`. Nada de variables de módulo con datos de usuarios |
| Todo trabajo largo va en bloques que se pueden retomar | Vercel corta a los 300 s (Lambda a los 900 s: se mide contra 300) | Importación por bloques con lease en una columna (informe 5.3) |
| Nada de CPU pesada en la API | La gratuita tiene 4 h de CPU al mes | Las miniaturas se generan en el navegador. El parseo de Excel, en un `worker_thread` |
| Nada de `SET` de sesión, `LISTEN`, locks consultivos de sesión ni `PREPARE` por SQL | El pooler de Neon trabaja en modo transacción | `SET LOCAL` dentro de la transacción. El lease, en una columna |
| `/api/salud` no toca la BD, y no hay pings | Neon escala a cero y tiene 100 CU-h al mes | Ya es así. No agregues tareas que despierten la BD |
| La app nunca borra objetos del bucket | Las claves de B2 de la gratuita no pueden borrar (D-14) | Lo que sobra lo limpia el ciclo de vida del bucket |
| Las claves de los objetos derivan del id de la pieza (`p/<pieza>/...`) | El Worker de la gratuita autoriza por la clave, sin consultar la BD | Las arma la API, nunca el navegador |
| Los errores que importan dejan rastro en la BD | Vercel Hobby guarda los logs una hora | Auditoría (D-17) y estado de los lotes en tablas |

## 2. Auditoría (D-17, RNF-11)

- **Toda escritura llama a `registrarAuditoria(tx, ...)` en su misma transacción.** La función recibe un `Tx` a propósito: si la escritura se revierte, su registro también.
- Se guarda **el valor anterior y el nuevo** de lo que cambió, no la fila entera.
- **El motivo es obligatorio** en las correcciones, las bajas y los cambios de estado (RF-05, RF-13, RF-23).
- La importación agrupa sus registros por lote (`lote_id`).
- **Cada prueba de una escritura verifica su registro.** Es la única defensa contra una ruta que escribe sin auditar.

## 3. Migraciones

- **Son aditivas y compatibles con el código anterior.** El CD corre las migraciones antes de publicar el código, mientras la versión anterior sigue sirviendo (A-08). Para renombrar o quitar una columna:
  1. agrega lo nuevo y despliega el código que usa las dos versiones;
  2. en un despliegue posterior, quita lo viejo.
- **Un default o un `not null` sobre una tabla con datos** necesita un valor para las filas existentes, en la misma migración.
- **Una migración mergeada no se edita.** La única excepción es una que falló al desplegar: como nunca se aplicó en AWS, se corrige el mismo archivo (`DEPLOYMENT.md`, «Si una migración falla»).
- En la gratuita, el espacio es de 1 GB (Neon). Vigila lo que más crece: la auditoría, el staging de la importación y los vectores.

## 4. Indicaciones que vienen del diseño

Son indicaciones que salieron de las sesiones de diseño (handoff 10) y no son decisiones de arquitectura:

- **Conflicto al aplicar un lote (RF-34).** Al aplicar un lote, revisa por cada fila si la pieza destino cambió después de armar el lote (compara `modificado_en` con la fecha del lote). Si cambió, la fila queda como «conflicto» y no se aplica.
- **Fotos huérfanas.** Si alguien sube una foto y no la confirma, el objeto queda en el bucket sin referencia. Se acepta, porque no hace daño: no es un error que haya que evitar en el código.
- **Lotes cortados.** Un lote cuyo lease venció se retoma cuando alguien abre la lista de importaciones (o consulta el lote). No hay proceso que lo retome solo.
- **Reintentos de la IA.** Los reintentos ante una falla de Workers AI o de Groq son cosa del código del componente `ia`, con un límite y sin bloquear al núcleo (RNF-16).
- **Visibilidad por rol (RF-57).** También cubre las **fotografías** y los **documentos** de la pieza, no solo los campos de la ficha: si no, por ejemplo, el contrato de comodato dejaría ver lo que la ficha oculta. Se aplica en el servidor, en la ficha, en la búsqueda y en la exportación (RNF-08).

**Se descartaron**, así que no se implementan:
- el control de concurrencia en la edición manual de la ficha (gana el último que guarda; la auditoría conserva los dos cambios);
- una pantalla de estado del sistema;
- las claves de idempotencia en las escrituras.

## 5. Lo que falta del prototipo

El prototipo base trae lo mínimo para mostrar cómo se construye un componente. Cada archivo lo dice en su encabezado. Lo que falta, por componente:

| Componente | Hecho | Falta |
|---|---|---|
| `autenticacion` | Inicio y cierre de sesión con usuario y contraseña, rate limit por IP en la BD, `GET /api/sesion` (con lo que el rol no ve); cambiar la propia contraseña (`POST /api/sesion/contrasena`, con su auditoría en la misma transacción y cerrando las demás sesiones) | La contraseña actual equivocada no tiene límite de intentos propio: solo la protege la sesión |
| `acceso` | Usuarios: alta con rol, editar el nombre, activar o desactivar, cambiar el rol y restablecer la contraseña (RF-51); roles con su matriz de permisos módulo × acción (RF-52); último administrador, también al quitar permisos de un rol (RF-53); visibilidad por rol de los campos de la ficha, las fotos y los documentos (RF-57, tabla `visibilidad_rol`), que viaja en `principal.ocultos` y aplican `consulta`, `adjuntos`, `piezas` (no deja cambiar lo oculto) y `auditoria` (historial de la pieza). Pantallas en Seguridad | Los roles precargados son un borrador (P-04) y no se precarga ninguna visibilidad (P-05). Los roles no se borran. `reportes` tiene que aplicar `principal.ocultos` en la exportación |
| `piezas` | La ficha completa validada contra el catálogo de campos, con mensajes por campo (RF-01, RF-12, RF-54); identificadores con las reglas de su tipo: unicidad, formato, correlativo, régimen e inmutabilidad, y la corrección por excepción con motivo (RF-03 a RF-05); piezas sin código I (RF-06); colecciones y subcolecciones (RF-07, RF-08) con su permiso `colecciones`; régimen y condiciones de uso (RF-09); baja y restauración (RF-13); estado con motivo e historial (RF-22, RF-23); catálogo jerárquico de ubicaciones y ubicación con historial automático (RF-24 a RF-26); información incompleta como vista `pieza_faltante` (RF-27); curación (RF-40), con sus pantallas | Que la importación deje las piezas pendientes de curación (RF-40) y escriba sus valores históricos: es de `importacion`. Al editar, un campo obligatorio no puede vaciarse, pero los que ya faltaban no bloquean (P-01) |
| `consulta` | Resumen del catálogo para Inicio y los contadores del menú; una sola caja de búsqueda (`q`) por código o texto; listas de trabajo (pendientes de código según el régimen, sin fotos); imagen principal en el listado. Búsqueda por código normalizado y por texto, paginada; filtros por estado, sin código de un tipo, incompletas y curación; por colección y ubicación con sus dependientes, por régimen y por cualquier campo de la ficha (`campo=clave:valor`), con los términos específicos del tesauro, todos combinables (RF-42, RF-43), sin lo que el rol no ve (RF-57); la ficha con los campos, términos, colección, régimen, estado, ubicación, faltantes e historiales. La búsqueda está en `consulta/servicio.ts`, para que `reportes` la reutilice. RNF-04 medido con 20 000 piezas (`docs/desarrollo/rendimiento.md`) | Los datos de origen de la ficha llegan con `importacion` (RF-44). Repetir la medición de RNF-04 en AWS |
| `configuracion` | Catálogo de campos (RF-54), tipos de identificador con sus reglas y regímenes (RF-55), regímenes de tenencia (RF-56), reglas de importación y criterios de duplicado (RF-58), datos de la institución (RF-59) y el tesauro o diccionario de cada campo, con sus pantallas | Que `piezas` e `importacion` apliquen estas reglas es trabajo de esos componentes. Los criterios de duplicado no se precargan: dependen de P-06 |
| `vocabularios` | Tesauros (RF-15), términos jerárquicos con sinónimos y sin ciclos (RF-16), diccionarios (RF-18), autocompletado que devuelve el término preferido (RF-19), desactivar y no eliminar términos en uso (RF-20), normalización de valores históricos uno por uno o en lote (RF-21) e importación desde Excel o CSV con la plantilla, que valida todo antes de cargar (RF-17), con sus pantallas. La hoja se lee con SheetJS en un worker_thread (`compartido/hoja.ts`), que también usará `importacion` | Que la ficha escriba en `asignacion_termino` es trabajo de `piezas`. No se precargan tesauros (P-03) |
| `adjuntos` | Fotos con tipo de vista, orden, imagen principal y miniatura generada en el navegador (RF-10); documentos con tipo, fecha y descripción, que se descargan con su nombre (RF-11); el logo de la institución (RF-59). Subida y lectura con URL prefirmada (A-03) y retiro como baja lógica con motivo, con sus pantallas. Las fotos o los documentos ocultos para el rol no se listan (RF-57). MinIO local en `docker-compose.yml` | El adaptador de la gratuita (Worker de medios). El tope de tamaño (20 MB, `MEDIOS_MAX_MB`) depende de P-07 |
| `importacion` | Lotes de Excel subidos al bucket (`imports/piezas/`) y leídos una vez en un worker_thread (RF-28); plantillas de mapeo, con «Inventario MATP» precargada desde el perfil público del lab (RF-29); validación, fechas y números del inventario, códigos concatenados normalizados y términos por etiqueta o sinónimo (RF-30, RF-31); clasificación en SQL por todos los identificadores y por los criterios de duplicado, con similitud por `pg_trgm` (RF-32 a RF-34); previsualización campo por campo (RF-35); decisión humana de duplicados y conflictos, aprobación según `regla_importacion` y cancelación (RF-33, RF-36); aplicación por bloques de 200 filas con lease en `lote_importacion`, que la pantalla retoma, y conflicto si la pieza cambió después de procesar (guía §4); datos de origen en `pieza.datos_origen`, ocultables por rol (RF-37); reporte de errores en Excel por URL del bucket (RF-38) y bitácora (RF-39). Lo que no existe en el catálogo no se crea: queda como observación y en el origen; los términos sin coincidencia, como valores históricos (RF-21) | Los criterios de duplicado no se precargan (P-06): sin criterios, solo cuentan los identificadores. Los criterios por similitud de otros campos que no sean la denominación no tienen índice. Si la hoja tiene filas vacías en medio, la lectura las salta y el número de fila del lote deja de coincidir con el del Excel desde ahí |
| `reportes` | Inventario general o por colección con sus subcolecciones (RF-45), por estado y por ubicación con subtotales (RF-46) e información incompleta con la completitud por colección (RF-47), en pantalla (`consulta:ver`) y en Excel o PDF con título, fecha, filtros y totales (`consulta:exportar`, RF-48); exportación de la búsqueda con los mismos filtros, reutilizando las condiciones de `consulta` (RF-48); exportación del catálogo completo en CSV por bloques o Excel (`configuracion:exportar`, RF-49). Sin lo que el rol no ve (RF-57). PDF con pdfkit en carga diferida y el logo de la institución si es PNG o JPEG | No hay módulo de permisos `reportes`: se usan `consulta` y `configuracion`. El Excel del catálogo completo pide ~570 MB de memoria con 20 000 piezas (`rendimiento.md`) |
| `ia` | Apagada por omisión (`IA_HABILITADA`; `GET /api/sesion` dice si está). Búsqueda por significado (RIA-02, `consulta:ver`) con embeddings bge-m3 de Workers AI en `embedding_pieza` (pgvector, HNSW coseno, 0008), con las condiciones y permisos de `consulta`; índice que se actualiza por bloques de unos 20 s desde Configuración › Índice de IA (`configuracion:editar`), que salta lo que no cambió (huella md5). Propuestas de datos para la ficha desde un texto libre con Groq (RIA-01, `piezas:editar`), con la frase de origen, el valor actual y la confianza; diccionarios y tesauros mapeados a sus valores (por etiqueta o sinónimo); se aplican con la edición normal de la ficha, que valida y audita. Reintentos con límite y espera; si falla, 503 sin afectar al núcleo (RNF-16). Proveedor `simulado` para local y pruebas, sin red | Usarla con datos reales necesita la autorización del museo y del arquitecto (D-01, RNF-18). El texto del embedding no lleva campos que algún rol tenga ocultos (RF-57); la extracción solo propone campos que el usuario ve. Las piezas nuevas o editadas no aparecen en la búsqueda por significado hasta actualizar el índice. Las pruebas no cubren la red real de Groq ni de Workers AI |
| `auditoria` | Registro en la misma transacción; consulta paginada con filtros (`seguridad:ver`) y el historial de cada pieza en su ficha (`piezas:aprobar`), sin lo que el rol no ve; un trigger rechaza UPDATE, DELETE y TRUNCATE (0006) | Que el usuario de la aplicación solo pueda insertar y leer (hoy la API usa el dueño de la BD): depende de la infraestructura de cada plataforma |
