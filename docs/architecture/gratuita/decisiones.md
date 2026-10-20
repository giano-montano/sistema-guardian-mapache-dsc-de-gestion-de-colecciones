# Decisiones de la arquitectura gratuita

Registro de las decisiones de plataforma de la arquitectura gratuita, **candidata a producción** en el museo (G-01). Por qué el stack y la infraestructura son los que son está en [`informe-laboratorio.md`](informe-laboratorio.md); la viabilidad y los riesgos, en [`evaluacion-viabilidad.md`](evaluacion-viabilidad.md).

- Lo que vale para las dos arquitecturas (lo lógico, el stack, el código) está en [`../decisiones.md`](../decisiones.md). El formato es el mismo.
- Lo propio de la AWS académica está en [`../aws-academico/decisiones.md`](../aws-academico/decisiones.md).

**La próxima es G-02.** Hasta el 2026-10-20, G-01 se llamaba D-26; la tabla de equivalencias está en [`../decisiones.md`](../decisiones.md#ids-renumerados-el-2026-10-20).

## Decisiones del laboratorio propias de la gratuita

La gratuita salió del laboratorio, cuyas decisiones están cerradas y congeladas en [`DECISIONS.md` de `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md), con su resumen en la sección 6 de [`informe-laboratorio.md`](informe-laboratorio.md). Conservan su ID y no se reabren aquí. Si una decisión nueva obliga a reabrir alguna, se anota con la evidencia y la decide el arquitecto.

Estas son las que solo tocan la gratuita. Las que valen para las dos (D-01, D-02, D-04, D-13, P-06 y P-07, y D-08 y P-04, reemplazadas por D-27) están en [`../decisiones.md`](../decisiones.md#decisiones-del-laboratorio-que-valen-para-las-dos).

| ID | Qué fija |
|---|---|
| D-03 | Base de datos en Neon Free, `aws-us-east-1` |
| D-05 | Segundo plano: en Vercel, la importación corre dentro del request, con *lease* y retoma al consultar el lote; en Render (plan B), en un `worker_thread`. El patrón de bloques con *lease* y retoma es común a las dos por D-24 |
| D-06 | Región N. Virginia: Neon `aws-us-east-1`, Vercel `iad1` (o Render Virginia) y B2 US East |
| D-11 | Runtime en Vercel Hobby (`iad1`, Fluid compute), con Render Free como plan B con el mismo código |
| D-12 | Objetos en Backblaze B2 (`us-east-005`), porque R2 pidió tarjeta |
| D-13 | La parte de plataforma de D-13: la SPA va en el mismo proyecto de Vercel que la API (`.vercel/output/static`) |
| D-14 | Respaldo de las fotos con el versionado de B2, sin una segunda copia; las claves de la app no llevan `deleteFiles` |
| «Stack propuesto», sin ID | El Worker de Cloudflare sirve las fotos con un token (JWT) y firma con S3 contra B2; el respaldo de la BD es un `pg_dump` diario por GitHub Actions hacia B2; Neon escala a cero, sin keep-alive |
| P-01 | Las cuentas de producción quedan a nombre del museo y se configuran en vivo con ellos; hace falta un runbook y una lista de quién lee cada aviso |
| P-02 | R2 pidió tarjeta: se reabrió el almacenamiento de objetos (D-12) |
| P-03 | Horario del personal: lunes a sábado de 07:00 a 19:00 (Lima). Solo importa para el keep-alive del plan B |
| P-05 | Vercel Hobby es de uso personal no comercial: se acepta con el riesgo documentado |

## Índice

| ID | Antes | Tema | Estado |
|---|---|---|---|
| [G-01](#g-01-la-gratuita-es-candidata-a-producción-sujeta-a-un-piloto-cerrada-2026-10-20) | D-26 | Estado de la arquitectura gratuita | Cerrada |

## Decisiones

### G-01: La gratuita es candidata a producción, sujeta a un piloto (cerrada, 2026-10-20)

- **Contexto:** hasta ahora los documentos la llamaban «la de producción». Pero:
  - depende de cinco proveedores gratuitos sin garantías de servicio;
  - el museo no tiene personal de TI y nadie tiene asignada la operación después del curso;
  - varias piezas no se probaron en la nube (Worker, respaldo por Actions, sesión, restauración de fotos);
  - el museo todavía no conoce ni aceptó sus riesgos.

  Por otro lado, el curso trabaja con la AWS académica (D-18), que caduca con el Learner Lab.
- **Decisión:** la gratuita es la **candidata a producción**. Se le presenta al museo como una alternativa viable con riesgos, y su adopción depende de un piloto que el museo acepte conociendo sus limitaciones. La evaluación, los riesgos y las condiciones de adopción están en [`evaluacion-viabilidad.md`](evaluacion-viabilidad.md). La validación (prueba técnica y piloto) queda **solo propuesta**: el equipo no se compromete a ejecutarla durante el curso. **Decidió el arquitecto.**
- **Alternativas:**
  - **Seguir llamándola producción:** sugiere una madurez operativa que no está demostrada.
  - **Tratarla como una prueba de concepto:** se queda corta, porque además hay que evaluar los riesgos para una institución real.
- **Consecuencias:**
  - el diseño no cambia: el C4, las decisiones del lab, las generales y la guía de transición siguen vigentes;
  - los documentos dicen «candidata a producción». El informe del lab no se edita porque está congelado, y donde dice «producción» se lee como el destino propuesto;
  - si se hace la validación, sus resultados van en un documento aparte.
- **Se reabre si:** el museo acepta y el piloto cumple las condiciones de adopción (pasa a producción), o el museo no acepta (se evalúa otra infraestructura, sin diseñarla antes).
