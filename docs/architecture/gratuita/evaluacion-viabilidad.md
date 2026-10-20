# Evaluación de viabilidad y riesgos de la arquitectura gratuita

**Estado:** propuesta técnica, pendiente de validación (D-26).

Este documento evalúa si conviene operar el sistema en la arquitectura gratuita, qué riesgos tiene y qué condiciones harían falta para adoptarla. No repite el diseño: lo enlaza. Los resultados de una validación, si se hace, van en un documento aparte, para no mezclar hipótesis con hechos.

## 1. Resumen

Para el museo se diseñó una alternativa de despliegue que usa solo capas gratuitas de servicios externos. Su objetivo es mantener el sistema accesible sin costos directos de infraestructura.

**Por qué es viable en lo técnico:** el laboratorio midió en la nube los requisitos que más dependen de la infraestructura (rendimiento, carga, importación y exportación), y los cumplió con margen (sección 3).

**Por qué no es todavía una solución de producción:**
- depende de cinco proveedores gratuitos, y ninguno da garantías de servicio;
- tiene cuotas cuyo agotamiento detiene el sistema;
- necesita una persona que atienda los avisos, y el museo no tiene personal de TI;
- algunas piezas no se probaron en la nube.

**La propuesta:** validarla con un piloto acotado, si el museo lo acepta conociendo estas limitaciones. Superar el piloto no autoriza por sí solo su uso permanente: eso es una decisión institucional aparte (sección 7).

La calidad del software y la confiabilidad de la infraestructura que lo ejecuta son cosas distintas. Este documento evalúa la segunda.

## 2. Contexto y restricciones

- **El curso trabaja con la AWS académica** ([`../aws-academico/plataforma.md`](../aws-academico/plataforma.md)). Es el prototipo del curso y vive en el Learner Lab, que es temporal: no puede quedarse en el museo. Si el museo quiere seguir usando el sistema después del curso, necesita otra infraestructura. La gratuita es la candidata que existe.
- **El museo** tiene de 3 a 7 usuarios y unas 4 000 piezas (con un techo de diseño de 20 000). No tiene personal de TI ni un presupuesto asignado para infraestructura.
- **Filtros que la arquitectura tuvo que cumplir:** costo cero sin tarjeta, operable sin TI y sin entrenamiento con los datos (RNF-13 y RNF-18). Por qué quedaron estos proveedores y no otros: [informe del laboratorio](informe-laboratorio.md), secciones 2 y 6.2, y el [Anexo B](anexos/B-alternativas.md).
- **El código es uno solo para las dos arquitecturas** (D-24). Lo que cambia al pasar de AWS a la gratuita está en [`transicion-desde-aws.md`](transicion-desde-aws.md).

## 3. Qué está demostrado y qué no

| Estado | Qué | Fuente |
|---|---|---|
| **Medido en la nube** | Búsquedas en menos de 5 s con 20 000 piezas, incluso en frío (RNF-04). 10 usuarios buscando durante una importación (RNF-05). Importación de 20 000 filas (RF-28). Exportación a Excel, PDF y CSV (RF-45, RF-48 y RF-49) | Informe, 6.3 |
| **Probado con datos de la nube, por script** | Respaldo de la BD y su restauración completa | Informe, 5.7 y A.8 |
| **Validado solo en local** | Worker de medios y su límite de CPU; subida de fotos; retoma de una importación cortada | Informe, 3.3 |
| **Sin probar** | Respaldo disparado por GitHub Actions; restauración de fotos desde el versionado; sesión desde el navegador; consumo real de la cuota de Neon (solo está proyectado) | Informe, 6.7 |
| **Sin evidencia posible antes de operar** | Cuánto tiempo de personas exige operarlo, y cuántos incidentes aparecen con uso real | Sección 6 |

## 4. La arquitectura en una vista

El diseño completo está en el [modelo C4](c4/) y en el [informe, sección 4](informe-laboratorio.md#4-vista-de-la-solución). Lo que importa para evaluar el riesgo es **qué deja de funcionar si falla cada proveedor**:

| Proveedor (capa gratuita) | Qué hace | Si falla o se agota |
|---|---|---|
| Vercel Hobby | La aplicación web y la API | **Se detiene todo el sistema.** El plan B es Render, con el mismo código |
| Neon Free | La base de datos | **Se detiene todo el sistema** |
| Backblaze B2 | Las fotos, los documentos y los respaldos | Dejan de verse las fotos y de correr los respaldos. Si se pierde la cuenta, se pierden las fotos (D-14) |
| Cloudflare | El Worker que sirve las fotos y, aparte, la IA | Dejan de verse las fotos. Las funciones de IA fallan sin afectar lo demás |
| GitHub | El código y el respaldo diario | Se dejan de hacer respaldos |
| Groq | El LLM (fuera del núcleo) | Solo fallan las funciones de IA |

## 5. Costos

**Costo monetario directo: cero, sin tarjeta en ninguna cuenta.** El único camino conocido a un cobro es pasar de los 10 GB de B2. Lo acotan dos cosas: el tope propio de la app (8 GB) y el Worker, que evita el cobro por salida de fotos. Al ritmo estimado de ~1 GB por año, ese tope se alcanza en unos 5 a 6 años ([Anexo C](anexos/C-cuotas.md)).

**Costo operativo: no es cero.** Infraestructura gratis no significa costo total cero. Estas cifras son **estimaciones sin medir**:

| Actividad | Esfuerzo estimado | Quién |
|---|---|---|
| Aprovisionar las cuentas con el museo y hacer la carga inicial ([runbook](runbook.md), sección 2) | Una o dos sesiones de medio día | Alguien técnico, con el titular del museo |
| Revisión mensual de cuotas en tres paneles (runbook, 3) | ~30 min al mes | El responsable designado |
| Restauración de prueba (runbook, 5) | ~1 h por trimestre | Alguien técnico |
| Atender un aviso o un incidente (runbook, 4) | Desconocido: depende del incidente | Alguien técnico |
| Revalidar las capas gratuitas cuando cambian, actualizar dependencias y renovar tokens | Desconocido | Alguien técnico |

Estos costos no los cubre ningún proveedor: los cubre una persona. **Al terminar el curso, hoy no hay nadie asignado.** Es la condición de adopción más importante (sección 7).

## 6. Riesgos

Los riesgos vienen de la tabla 6.6 del informe y del Anexo C.2, reducidos a lo que afecta al museo. El **riesgo residual** es lo que queda aunque la mitigación funcione.

| # | Riesgo | Impacto para el museo | Mitigación | Riesgo residual |
|---|---|---|---|---|
| R1 | Sin garantías de servicio: un proveedor gratuito puede caer, degradarse o cerrar su capa gratuita | Interrupción parcial o total, sin plazo de recuperación | Código portable entre proveedores (D-24); alternativas documentadas (Anexo B); exportación completa del catálogo (RF-49) | El tiempo fuera de servicio depende de cuándo alguien técnico pueda actuar |
| R2 | Cambian las condiciones de una capa gratuita: piden tarjeta, recortan cuotas o cambian precios | Hay que migrar ese servicio | Revalidar al crear cada cuenta. **Ya pasó dos veces:** Cloudflare R2 pidió tarjeta y Render bajó su ancho de banda de 100 a 5 GB | Cada cambio exige trabajo técnico que el museo no tiene |
| R3 | Se agota la cuota de cómputo de Neon (proyectada en ≤ 78 de 100 h, sin medir) | **Sin base de datos hasta el mes siguiente** | La BD se apaga sola cuando no se usa; revisión mensual; restaurar en otro proyecto (runbook 4.4) | Es el margen más estrecho, y no está medido |
| R4 | Se agota la CPU de Vercel (proyectada en ~5 %) | API pausada 30 días | Plan B en Render, medido y con el mismo código | Bajo |
| R5 | Términos de Vercel Hobby: solo uso personal y no comercial, con un solo titular (P-05, riesgo aceptado en el lab) | Vercel puede suspender el proyecto si considera que el uso no califica | Plan B en Render | Depende de cómo interprete Vercel el uso por una institución |
| R6 | Se pierde la cuenta de B2, que guarda las fotos y los respaldos (D-14) | **Pérdida de las fotos.** La BD sobrevive en Neon | Segundo factor y titular institucional. Respuesta prevista si se reabre: una copia en otro proveedor (D-14) | Riesgo aceptado: una sola copia de las fotos |
| R7 | El respaldo falla y nadie lo nota | Días sin respaldo. A los 28 días seguidos de fallos no queda ninguno | El aviso de GitHub llega a un destinatario designado; revisión mensual | Si nadie lee el aviso, la protección no existe |
| R8 | Credenciales: seis cuentas con sus tokens y secretos | Acceso no autorizado, o perder el acceso a una cuenta | Segundo factor; claves con el mínimo de permisos y sin borrado (D-14); gestor de secretos del museo (runbook 1) | Recuperar una cuenta cuyo titular ya no está depende de cada proveedor |
| R9 | No hay personal técnico | Incidentes sin atender durante días o semanas. Los logs de Vercel duran una hora | Runbook con procedimientos y un responsable designado | Es el riesgo dominante: ninguna mitigación técnica lo reemplaza |
| R10 | Los datos personales (donantes y comodatarios) quedan en proveedores de EE. UU. (Ley 29733, RNF-18) | Obligaciones legales de la institución | El manual técnico registra qué datos van a qué proveedor; la IA no vectoriza datos personales | La institución tiene que evaluarlo y aceptarlo |

## 7. Propuesta de validación y condiciones de adopción

Se propone validar en dos etapas. **Es solo una propuesta:** el equipo no se compromete a ejecutarla durante el curso (D-26).

**Etapa 1: prueba técnica.**
- Quién y cómo: el equipo, en cuentas propias y con datos sintéticos.
- Objetivo: cerrar lo que la sección 3 deja sin probar.
- Cómo hacerla: [`transicion-desde-aws.md`](transicion-desde-aws.md), sección 7.
- Las cuentas personales sirven para probar, pero **no se convierten en la infraestructura del museo.**

**Etapa 2: piloto institucional,** solo si el museo lo acepta:
- **Alcance acordado** con el museo, por uno o dos meses, en **cuentas institucionales** (P-01).
- **Datos:** ficticios o anonimizados al inicio. Los datos reales solo entran con autorización de la institución, con el control de acceso configurado y después de una restauración comprobada (RNF-14 y RNF-18).
- **Se mide:**
  - los incidentes y el tiempo de cada interrupción;
  - el consumo de cada cuota frente a su límite;
  - las horas de operación reales, contra las de la sección 5;
  - si el personal puede hacer sus tareas.
- **Quién supervisa:** un responsable designado por el museo, más un contacto técnico. Cada incidente se registra con su fecha, su causa y lo que se hizo.
- **Se detiene antes de tiempo si:**
  - se pierden datos;
  - aparece un cobro;
  - una cuota agotada deja el sistema fuera de servicio sin una salida inmediata;
  - o el museo se queda sin responsable.

**Al cerrar cualquiera de las dos etapas:**
- los datos se entregan al museo: la exportación completa (RF-49), el último dump y las fotos;
- se retiran los accesos;
- se dan de baja las cuentas que no sigan.

**Para pasar a producción hacen falta, como mínimo:**
1. un responsable con tiempo asignado y un contacto técnico disponible;
2. las cuentas a nombre del museo, con segundo factor y los secretos bajo su control;
3. que la institución acepte por escrito los riesgos residuales R1, R5, R6, R9 y R10;
4. una restauración completa documentada, de la BD y de las fotos;
5. un piloto que termine sin activar ningún criterio de detención.

## 8. Conclusión preliminar

**Viable en lo técnico, con restricciones. La viabilidad operativa está pendiente de validación.** El sistema puede correr a costo cero con el rendimiento que piden los requisitos. Lo que no está demostrado es que se pueda **sostener** sin personal técnico.

Si el piloto no resulta, o el museo no acepta los riesgos, se puede evaluar otra infraestructura. El código es portable (D-24). Esa alternativa no se diseña ahora.

**Para la reunión con el museo:**
- La aplicación puede funcionar sin pagar infraestructura, y su rendimiento está medido.
- Depende de servicios gratuitos que no garantizan su disponibilidad, y necesita una persona que reciba los avisos y alguien técnico a quien llamar.
- Proponemos probarlo con un piloto corto, con su participación y sin datos reales al inicio.
- El uso permanente es una decisión de ustedes, después del piloto.

**Preguntas para el museo:**
- ¿Quieren hacer el piloto?
- ¿Quién sería el responsable?
- ¿A nombre de quién quedan las cuentas?
- ¿Se pueden usar datos reales, y con qué autorización?
- ¿Aceptan los riesgos residuales?
