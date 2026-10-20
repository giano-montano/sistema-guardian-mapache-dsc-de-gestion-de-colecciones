# Arquitectura como código: guía para el equipo y sus agentes

Esta carpeta guarda la arquitectura del sistema. Hay **dos arquitecturas con el mismo diseño lógico** (D-18), y cada una tiene su propio modelo C4 en LikeC4:

| Carpeta | Arquitectura | Para qué |
|---|---|---|
| [`gratuita/`](gratuita/) | Gratuita: Vercel, Neon, Backblaze B2, Cloudflare y GitHub | **Candidata a producción** en el museo, a costo cero y sin tarjeta, sujeta a un piloto (G-01). Viene del laboratorio, que está congelado |
| [`aws-academico/`](aws-academico/) | AWS académica: Lambda, RDS y S3 en AWS Academy Learner Lab | **Prototipo del curso.** Existe para cumplir el fin académico y no tiene que vivir para siempre |

```
docs/architecture/
  AGENTS.md              esta guía (CLAUDE.md la importa)
  decisiones.md          decisiones generales, que valen para las dos (D-xx)
  gratuita/
    decisiones.md        decisiones propias de la gratuita (G-xx)
    c4/                  modelo LikeC4 de la arquitectura gratuita (proyecto "gratuita")
    informe-laboratorio.md, anexos/   por qué la gratuita es como es (lab congelado; no se editan)
    runbook.md           operación y aprovisionamiento (borrador)
    transicion-desde-aws.md   qué cambia al llevar el código de la AWS académica a la gratuita
    evaluacion-viabilidad.md  viabilidad, riesgos, costos operativos y condiciones de adopción (G-01)
  aws-academico/
    decisiones.md        decisiones propias de la AWS académica (A-xx)
    c4/                  modelo LikeC4 del prototipo en AWS (proyecto "aws-academico")
    plataforma.md        Learner Lab verificado, mapeo, límites, evidencia medida y costos
```

Si eres un agente de IA, lee esta guía completa antes de tocar un `.c4`. Si tienes la skill `likec4-dsl`, úsala para la sintaxis. Si no, usa la documentación oficial: <https://likec4.dev/dsl/>.

## Fuente de verdad

El modelo **dibuja** decisiones; no las toma.

| Qué | Dónde manda |
|---|---|
| Decisiones que valen para las dos arquitecturas (D-xx) | [`decisiones.md`](decisiones.md) |
| Decisiones propias de cada arquitectura | [`gratuita/decisiones.md`](gratuita/decisiones.md) (G-xx) y [`aws-academico/decisiones.md`](aws-academico/decisiones.md) (A-xx) |
| Decisiones del lab (D-01 a D-14), congeladas. Las que valen para las dos las indexa el archivo general; las de la gratuita, el suyo | [`DECISIONS.md` en `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md) |
| Por qué cada contenedor y cada proveedor de la gratuita | [`gratuita/informe-laboratorio.md`](gratuita/informe-laboratorio.md), secciones 4 y 5 |
| Restricciones del Learner Lab, mapeo y evidencia de AWS | [`aws-academico/plataforma.md`](aws-academico/plataforma.md) |
| Requisitos (RF, RNF) | La ERS y el catálogo del grupo |

Si el modelo y las decisiones no coinciden, ganan las decisiones: se corrige el modelo. Si algo que quieres modelar contradice una decisión cerrada, **no lo modeles**: avísale al arquitecto. Lo que está en discusión lleva el tag `#propuesto`.

## Dos modelos con el mismo diseño lógico

Son dos proyectos LikeC4 independientes (lo decidió el arquitecto, D-18). Comparten a propósito una parte idéntica:
- el contexto (`model/contexto.c4`);
- los 12 componentes de la API (`model/componentes-api.c4`, D-16);
- el flujo de importación por lotes.

**Si cambias algo lógico** (una persona, un componente, una dependencia entre componentes, un requisito), cámbialo **en los dos modelos, en el mismo commit**. Lo que difiere es solo la plataforma:

| Pieza | `gratuita/c4` | `aws-academico/c4` |
|---|---|---|
| Contenedores | SPA, API, BD, bucket de medios, **Worker de medios**, **tarea de respaldo** y **bucket de respaldos** | SPA, API, BD y bucket de medios |
| Lectura de fotos | Token de la API, validado por el Worker (`fotos-por-token`) | URL prefirmada de S3 (`fotos-por-url-prefirmada`) |
| Despliegue | Un `proveedor` por cuenta (Vercel, Neon, B2, Cloudflare, GitHub, Groq) y el plan B en Render | Un `proveedor` (AWS) con un `servicio` por servicio gestionado (Lambda, RDS, S3) |
| Enlaces de detalle | `../../informe-laboratorio.md` | `../../plataforma.md` y, para lo común, `../../../gratuita/informe-laboratorio.md` |

## Ver y validar

Desde la raíz del repo. No hace falta instalar nada: `npx` baja la versión fijada. `<modelo>` es `docs/architecture/gratuita/c4` o `docs/architecture/aws-academico/c4`.

| Para | Comando |
|---|---|
| Ver los diagramas con recarga en vivo | `npx -y likec4@1.59.4 serve <modelo>` (abre `http://localhost:5173`) |
| Validar un modelo | `npx -y likec4@1.59.4 validate --json --no-layout <modelo>` (`totalErrors` debe ser 0). El filtro `--file` a veces no encuentra el archivo por las tildes de la ruta: valida el modelo entero |
| Exportar los PNG (estáticos y colaboración) | `npx -y likec4@1.59.4 export png --light --flat -o internals/insumos-para-entregables-curso/diagramas-c4/<arquitectura>/estaticas-y-colaboracion <modelo>` (las imágenes quedan fuera de git; la primera vez baja Playwright). Los flujos salen como diagrama de colaboración |
| Exportar los flujos como secuencia | `npx -y likec4@1.59.4 export png --light --sequence -f <vista> --flat -t 60 -o internals/insumos-para-entregables-curso/diagramas-c4/<arquitectura>/secuencia <modelo>`. Sin `--sequence`, la exportación ignora `variant sequence` |

En VS Code, la extensión **LikeC4** muestra la vista previa y los errores mientras escribes, y reconoce los dos proyectos.

**Versión fijada: 1.59.4.** Si se sube, se cambia en todos los comandos de esta guía, en el mismo commit.

## Estructura de cada modelo

```
<arquitectura>/c4/
  likec4.config.json   define el proyecto (todo .c4 bajo esta carpeta le pertenece): "gratuita" o "aws-academico"
  spec.c4              vocabulario: tipos, relaciones, nodos y tags. Se cambia solo si el equipo lo acuerda
  model/
    contexto.c4        nivel 1: personas, el sistema y los sistemas externos (igual en los dos)
    contenedores.c4    nivel 2: `extend sistema { ... }`
    componentes-api.c4 nivel 3: `extend sistema.api { ... }` (igual en los dos, salvo descripciones de plataforma)
  deployment.c4        nodos de despliegue con `instanceOf`
  views/
    estaticas.c4       contexto, contenedores y componentes (dos vistas: dependencias y datos)
    flujos.c4          vistas dinámicas: secuencia y colaboración
    despliegue.c4      vistas de despliegue
```

La exportación, la búsqueda semántica y el respaldo son casi lineales y no tienen vista dinámica: basta con su relación en el modelo y la sección del informe o de la plataforma.

## Vocabulario (`spec.c4`)

| Nivel | Tipo | Úsalo para |
|---|---|---|
| 1 | `persona` | Un rol humano: personal del museo, administrador |
| 1 | `sistema` | El sistema propio. Hay **uno**, con id `sistema` |
| 1 | `externo` | Lo que no operamos ni configuramos más allá de una clave: Workers AI, Groq |
| 2 | `spa` | La SPA en el navegador |
| 2 | `api` | La API (Hono) |
| 2 | `worker` | El Worker de medios (solo en la gratuita) |
| 2 | `bd` | PostgreSQL |
| 2 | `almacen` | Los buckets |
| 2 | `tarea` | Trabajos programados: el respaldo en GitHub Actions (solo en la gratuita) |
| 3 | `componente` | Un módulo dentro de un contenedor. Corresponde a una carpeta de código |

La BD y los buckets son **contenedores del sistema**, aunque sean servicios gestionados: guardan nuestros datos y los configuramos nosotros. Qué servicio los aloja se ve en el despliegue, no en el modelo lógico.

**Relaciones:** el tipo dice el protocolo y el título, qué se hace.

| Tipo | Protocolo |
|---|---|
| `-[https]->` | HTTP sobre TLS |
| `-[sql]->` | SQL (`pg`) |
| `-[s3]->` | API S3 firmada con SigV4 |
| `-[programado]->` | Disparo por cron (solo en la gratuita) |

**Tags:**

| Tag | Marca |
|---|---|
| `#propuesto` | Algo en discusión, todavía no decidido |
| `#fuera-del-nucleo` | Lo que la matriz ISO deja fuera del núcleo (búsqueda semántica, IA) |
| `#no-probado` | Lo que no se midió en la nube |
| `#plan-b` | Lo que solo existe con el plan B (Render; solo en la gratuita) |
| `#resumen` | Una relación de despliegue que resume varias del modelo lógico entre las mismas instancias. La vista excluye las demás, para que no salga «[...]» |

**Nodos de despliegue:**
- `proveedor`: una cuenta;
- `region`: una región dentro del proveedor;
- `servicio`: un servicio gestionado dentro de una región (solo en la académica: Lambda, RDS, S3);
- `cliente`: el navegador del usuario.

## Convenciones

- **Ids** en ASCII, minúsculas y con guiones, sin tildes: `importacion`, `workers-ai`, `respaldo-diario`. Sin puntos: el punto separa la ruta (`sistema.api.importacion`).
- **Títulos y descripciones** en español, con tildes. Cada elemento lleva:
  - un **título**;
  - una **descripción** de una o dos líneas que diga su responsabilidad;
  - una **tecnología** en contenedores y componentes;
  - **metadatos** para la trazabilidad:
    - `requisitos`, con los RF y RNF que cubre;
    - `codigo`, con la carpeta que lo implementa;
    - `decision`, con el ID que lo fija (D-xx, G-xx o A-xx), si hay uno;
    - `casos-de-uso`, solo en las personas: los CU de la ERS en los que el actor es principal (ERS 2.3).
- **Las relaciones** van del que inicia hacia el que responde. El título es un verbo en presente: "lee y escribe piezas".
- **Entre archivos**, toda referencia usa la ruta completa: `sistema.api`, no `api`. Dentro de un mismo bloque se puede usar el nombre corto.
- **Los números no se copian.** Latencias y cuotas viven en el informe o en la plataforma, y se enlazan con `link`.
- **Nada sensible:** ni secretos, ni URLs con credenciales, ni datos reales del museo (RNF-18).
- **Un componente es un módulo con responsabilidad propia**, del tamaño de una carpeta. Las clases, las tablas y las funciones no son componentes.

## Chuleta de sintaxis

Validada con LikeC4 1.59.4.

**Elemento con todo lo que pide la convención:**

```likec4
model {
  extend sistema {
    api = api 'API' {
      technology 'TypeScript, Hono, Node 22'
      description 'Negocio, autorización, importación, exportación y medios'
      metadata {
        requisitos ['RNF-04', 'RNF-08']
        codigo 'api/src'
        decision 'A-01'
      }
      link ../../plataforma.md 'Plataforma AWS académica'
    }
    api -[sql]-> bd 'lee y escribe piezas'
  }
  sistema.api -[https]-> workers-ai 'pide el embedding de la consulta'
}
```

**Vistas estáticas:** `include *` dentro de una vista `of X` muestra X, sus hijos directos y los vecinos con los que se relacionan. Si varias relaciones entre los mismos elementos salen como «[...]», se les da título con `include X -> Y with { title '...' }`.

**Despliegue:** hereda las relaciones del modelo lógico.

```likec4
deployment {
  cliente navegador 'Navegador' {
    instanceOf sistema.spa
  }
  proveedor aws 'AWS Academy Learner Lab' {
    region us-east-1 'us-east-1 (N. Virginia)' {
      servicio lambda 'AWS Lambda' {
        api = instanceOf sistema.api
      }
    }
  }
}
views {
  deployment view despliegue {
    include navegador, navegador.**, aws, aws.us-east-1, aws.us-east-1.lambda, aws.**
  }
}
```

- **Incluye cada nodo por su nombre** además de `nodo.**`: si no, LikeC4 no dibuja la caja de un nodo con una sola instancia.
- **En las vistas de despliegue, `with { title }` no tiene efecto.** Para que una relación agregada no salga como «[...]», se declara una relación de despliegue con el título y el tag `#resumen`, y se excluyen las demás: `exclude A -> B where tag is not #resumen`.

**Flujo:** `<-` es la respuesta. Hay más bloques: `alt`/`when`/`else`, `opt`, `loop`, `parallel` y `try`/`catch`.

```likec4
views {
  dynamic view busqueda-por-codigo {
    title 'Búsqueda por código (RNF-04)'
    variant sequence
    consulta -> sistema.spa 'escribe el código'
    sistema.spa -> sistema.api 'GET /api/piezas?codigo='
    sistema.api -> sistema.bd 'busca por identificador'
    sistema.api <- sistema.bd 'pieza'
    sistema.spa <- sistema.api 'JSON'
  }
}
```

**Errores típicos:**
- usar un tipo que no está en el `spec.c4` de ese modelo;
- un id con punto o con tilde;
- una referencia corta que cruza de archivo;
- una relación entre un padre y su propio hijo, que LikeC4 prohíbe.

## Qué entregable del curso sale de dónde

| Entregable | Sale de | Dónde vive |
|---|---|---|
| Diagrama de Componentes (Modelo de Implementación) | Vistas de componentes (nivel 3) | El modelo |
| Diagrama de Despliegue | `deployment view` | El modelo |
| Diagrama de Secuencias | Vista dinámica con `variant sequence` | El modelo |
| Diagrama de Colaboración | La misma vista dinámica sin `variant`: muestra los pasos numerados sobre los elementos | El modelo |
| Modelo de Base de Datos | Las migraciones SQL, que son la fuente de verdad | El código. Para el curso, un ER en `internals/insumos-para-entregables-curso/` |
| Diagrama de Clases con diccionario, Diagrama de Estados | Insumos que arma el arquitecto | `internals/insumos-para-entregables-curso/`, fuera de git |

El documento de arquitectura del curso usa el modelo `aws-academico` y se arma en `internals/documento-arquitectura/`.

## Flujo de trabajo (agentes y personas)

1. Lee las decisiones y la documentación de la arquitectura que vas a tocar antes de modelar algo nuevo.
2. Decide si el cambio es lógico (va en los dos modelos) o de plataforma (va en uno).
3. Edita el archivo del nivel que corresponde. Si de verdad hace falta un tipo nuevo, propónlo en `spec.c4`, no lo inventes en el modelo.
4. Valida cada modelo que tocaste: `totalErrors` tiene que ser 0.
5. Mira la vista con `serve`: que se lea sin cruces absurdos y que nada quede suelto.
6. Haz un commit por cambio de modelo, con lo que cambió y por qué.

Las imágenes exportadas **no** se commitean: se regeneran desde el modelo.
