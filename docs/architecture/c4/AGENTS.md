# Modelo C4 con LikeC4: guía para el equipo y sus agentes

Esta carpeta guarda la arquitectura del sistema **como código**. Es un solo modelo en archivos `.c4`, y de él salen todos los diagramas: contexto, contenedores, componentes, despliegue y flujos. Se edita como texto, se revisa en un diff y se valida con un comando.

El modelo dibuja **dos arquitecturas** con un mismo diseño lógico (D-18): la **gratuita**, que es la de producción, y la de **AWS**, que es el prototipo del curso. Lee la sección [Dos arquitecturas en un modelo](#dos-arquitecturas-en-un-modelo) antes de editar.

Si eres un agente de IA, lee esta guía completa antes de tocar un `.c4`. Si tienes la skill `likec4-dsl`, úsala para la sintaxis. Si no, usa la documentación oficial: <https://likec4.dev/dsl/>.

## Fuente de verdad

El modelo **dibuja** decisiones; no las toma.

| Qué | Dónde manda |
|---|---|
| Decisiones nuevas del producto (D-15 en adelante), con la arquitectura a la que aplican | [`../decisiones.md`](../decisiones.md) |
| Decisiones del lab (D-01 a D-14: stack, proveedores de la gratuita), congeladas | [`DECISIONS.md` en `lab@3fa1058`](https://github.com/giano-montano/sistema-guardian-mapache-dsc-de-gestion-de-colecciones/blob/3fa1058/DECISIONS.md) |
| Por qué cada contenedor y cada proveedor de la gratuita | [`../gratuita/informe-laboratorio.md`](../gratuita/informe-laboratorio.md), secciones 4 y 5 |
| Restricciones verificadas del Learner Lab y mapeo a AWS | [`../aws/plataforma-aws.md`](../aws/plataforma-aws.md) |
| Requisitos (RF, RNF) | La ERS y el catálogo del grupo |

Si el modelo y las decisiones no coinciden, ganan las decisiones: se corrige el modelo. Si algo que quieres modelar contradice una decisión cerrada, **no lo modeles**: avísale al arquitecto. Lo que está en discusión lleva el tag `#propuesto`.

## Ver y validar

Desde la raíz del repo. No hace falta instalar nada: `npx` baja la versión fijada.

| Para | Comando |
|---|---|
| Ver los diagramas con recarga en vivo | `npx -y likec4@1.59.4 serve docs/architecture/c4` (abre `http://localhost:5173`) |
| Validar todo el modelo | `npx -y likec4@1.59.4 validate docs/architecture/c4` |
| Validar solo lo que editaste (agentes) | `npx -y likec4@1.59.4 validate --json --no-layout --file <archivo.c4> docs/architecture/c4` |
| Exportar PNG para los documentos del curso | `npx -y likec4@1.59.4 export png --light --flat -o internals/insumos-para-entregables-curso/diagramas-c4/estaticas-y-colaboracion docs/architecture/c4` (deja las imágenes fuera de git; la primera vez baja Playwright). Los flujos salen como diagrama de colaboración |
| Exportar los flujos como diagrama de secuencia | `npx -y likec4@1.59.4 export png --light --sequence -f importacion-por-lotes -f fotos-por-token-gratuita -f fotos-por-url-prefirmada-aws --flat -t 60 -o internals/insumos-para-entregables-curso/diagramas-c4/secuencia docs/architecture/c4` (sin `--sequence`, la exportación ignora `variant sequence`) |

En VS Code, la extensión **LikeC4** muestra la vista previa y los errores mientras escribes.

**Versión fijada: 1.59.4.** Si se sube, se cambia en todos los comandos de esta guía, en el mismo commit. Cuando el repo tenga `package.json`, estos comandos pasan a ser scripts de npm.

## Estructura

```
docs/architecture/c4/
  likec4.config.json   define el proyecto (todo .c4 bajo esta carpeta le pertenece)
  spec.c4              vocabulario: tipos, relaciones, nodos y tags. Se cambia solo si el equipo lo acuerda
  model/
    contexto.c4        nivel 1: personas, el sistema y los sistemas externos
    contenedores.c4    nivel 2: `extend sistema { ... }`
    componentes-api.c4 nivel 3: `extend sistema.api { ... }`; un archivo por contenedor que lo amerite
  deployment/
    gratuita.c4        nodos por proveedor y región de la gratuita (y el plan B en Render)
    aws.c4             la cuenta del Learner Lab, us-east-1 y un nodo por servicio gestionado
  views/
    estaticas.c4       vistas de contexto, contenedores y componentes
    flujos.c4          vistas dinámicas: secuencia y colaboración
    despliegue.c4      vistas de despliegue
```

Las vistas que hay hoy:

| Vista | Arquitectura |
|---|---|
| `contexto` | Común |
| `componentes-api` y `componentes-api-datos` | Común |
| `importacion-por-lotes` | Común |
| `contenedores-gratuita`, `fotos-por-token-gratuita`, `despliegue-gratuita` y `despliegue-gratuita-plan-b` | Gratuita |
| `contenedores-aws`, `fotos-por-url-prefirmada-aws` y `despliegue-aws` | AWS |

La exportación, la búsqueda semántica y el respaldo son casi lineales y no tienen vista dinámica: basta con su relación en el modelo y la sección del informe.

## Dos arquitecturas en un modelo

Es un solo proyecto LikeC4 (D-18). Duplicar el contexto, los 12 componentes y la importación costaría más que filtrar.

- **Sin tag, es común.** `#gratuita` y `#aws` marcan los elementos y las relaciones que existen en una sola arquitectura. Por ejemplo, el Worker de medios y el respaldo con GitHub Actions llevan `#gratuita`, y la lectura de fotos con URL prefirmada lleva `#aws`.
- **Las vistas propias de una arquitectura terminan en `-gratuita` o `-aws`** y llevan el título en su carpeta: `Común / …`, `Gratuita / …`, `AWS / …`. Cada una excluye lo de la otra:

  ```likec4
  exclude * where tag is #gratuita
  exclude * -> * where tag is #gratuita
  ```

  En las vistas de despliegue basta con la segunda línea: las instancias ya son de una sola arquitectura, pero las relaciones se heredan entre las instancias que existen en las dos (por ejemplo, navegador → bucket de medios).
- **El proveedor no va en el modelo lógico.** La tecnología de un contenedor común es neutral (`PostgreSQL 18, pgvector`, `API S3, privado y versionado`), y el proveedor se ve en el despliegue.
- **Las descripciones comunes no nombran un proveedor.** Si algo cambia según la arquitectura, se dice en la descripción: «token del Worker en la gratuita, URL prefirmada en AWS».
- **Un flujo que difiere entre arquitecturas** tiene una vista dinámica por arquitectura. Un flujo que no difiere es uno solo, y en él se dice «el bucket», no «B2».

## Vocabulario (`spec.c4`)

| Nivel | Tipo | Úsalo para |
|---|---|---|
| 1 | `persona` | Un rol humano: personal del museo, administrador |
| 1 | `sistema` | El sistema propio. Hay **uno**, con id `sistema` |
| 1 | `externo` | Lo que no operamos ni configuramos más allá de una clave: Workers AI, Groq |
| 2 | `spa` | La SPA en el navegador |
| 2 | `api` | La API (Hono) |
| 2 | `worker` | El Worker de medios (Cloudflare; solo en la gratuita) |
| 2 | `bd` | PostgreSQL (Neon o RDS) |
| 2 | `almacen` | Los buckets (B2 o S3) |
| 2 | `tarea` | Trabajos programados: el respaldo en GitHub Actions (solo en la gratuita) |
| 3 | `componente` | Un módulo dentro de un contenedor. Corresponde a una carpeta de código |

La BD y los buckets son **contenedores del sistema**, aunque sean servicios gestionados (Neon, B2, RDS, S3): guardan nuestros datos y los configuramos nosotros. Qué proveedor los aloja se ve en el despliegue, no en el modelo lógico.

**Relaciones:** el tipo dice el protocolo y el título, qué se hace.

| Tipo | Protocolo |
|---|---|
| `-[https]->` | HTTP sobre TLS |
| `-[sql]->` | SQL (`pg`) |
| `-[s3]->` | API S3 firmada con SigV4 |
| `-[programado]->` | Disparo por cron |

**Tags:**

| Tag | Marca |
|---|---|
| `#propuesto` | Algo en discusión, todavía no decidido |
| `#fuera-del-nucleo` | Lo que la matriz ISO deja fuera del núcleo (búsqueda semántica, IA) |
| `#no-probado` | Lo que el lab no midió en la nube |
| `#plan-b` | Lo que solo existe con el plan B (Render) |
| `#gratuita` | Lo que solo existe en la arquitectura gratuita |
| `#aws` | Lo que solo existe en la arquitectura de AWS |
| `#resumen` | Una relación de despliegue que resume varias del modelo lógico entre las mismas instancias. La vista excluye las demás, para que no salga «[...]» |

**Nodos de despliegue:**
- `proveedor`: una cuenta (Vercel, Neon, B2, Cloudflare, GitHub, AWS);
- `region`: una región dentro del proveedor;
- `servicio`: un servicio gestionado dentro de una región (Lambda, RDS, S3). Se usa cuando un proveedor aloja varias piezas;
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
    - `decision`, con la D-xx que lo fija, si hay una;
    - `casos-de-uso`, solo en las personas: los CU de la ERS en los que el actor es principal (ERS 2.3).
- **Las relaciones** van del que inicia hacia el que responde. El título es un verbo en presente: "lee y escribe piezas".
- **Entre archivos**, toda referencia usa la ruta completa: `sistema.api`, no `api`. Dentro de un mismo bloque se puede usar el nombre corto.
- **Los números no se copian.** Latencias y cuotas viven en el informe o en la plataforma AWS. Se enlazan desde `model/` o `views/` con `link ../../gratuita/informe-laboratorio.md 'Informe 5.1'` o `link ../../aws/plataforma-aws.md 'Plataforma AWS'`.
- **Nada sensible:** ni secretos, ni URLs con credenciales, ni datos reales del museo (RNF-18).
- **Un componente es un módulo con responsabilidad propia**, del tamaño de una carpeta. Las clases, las tablas y las funciones no son componentes.

## Chuleta de sintaxis

Validada con LikeC4 1.59.4 contra este `spec.c4`.

**Elemento con todo lo que pide la convención:**

```likec4
model {
  extend sistema {
    api = api 'API' {
      technology 'TypeScript, Hono, Node 22'
      description 'Negocio, autorización, importación, exportación y tokens de medios'
      metadata {
        requisitos ['RNF-04', 'RNF-08']
        codigo 'api/src'
        decision 'D-11'
      }
      link ../../gratuita/informe-laboratorio.md 'Informe 5.1'
    }
    api -[sql]-> bd 'lee y escribe piezas'
  }
  sistema.api -[https]-> workers-ai 'pide el embedding de la consulta'
}
```

**Vistas estáticas:** `include *` dentro de una vista `of X` muestra X, sus hijos directos y los vecinos con los que se relacionan.

```likec4
views {
  view contexto {
    title 'Contexto'
    include *
  }
  view contenedores of sistema {
    title 'Contenedores'
    include *
  }
  view componentes-api of sistema.api {
    title 'Componentes de la API'
    include *
  }
}
```

**Despliegue:** hereda las relaciones del modelo lógico.

```likec4
deployment {
  cliente navegador 'Navegador (Lima)' {
    instanceOf sistema.spa
  }
  proveedor vercel 'Vercel Hobby' {
    region iad1 'iad1 (N. Virginia)' {
      instanceOf sistema.api
    }
  }
}
views {
  deployment view despliegue {
    title 'Despliegue'
    include navegador, navegador.**, vercel, vercel.iad1, vercel.**
  }
}
```

Incluye cada nodo por su nombre además de `nodo.**`: si no, LikeC4 no dibuja la caja de un nodo con una sola instancia, y el proveedor y la región desaparecen del diagrama.

**Varias relaciones entre las mismas instancias salen como «[...]».** En las vistas de despliegue, `include ... with { title }` no tiene efecto. Hay que declarar una relación de despliegue con el título y el tag `#resumen`, y excluir las demás:

```likec4
deployment {
  aws.us-east-1.lambda.api -[sql]-> aws.us-east-1.rds.bd 'lee y escribe piezas, sesiones, lotes, auditoría y vectores' {
    #resumen
  }
}
views {
  deployment view despliegue-aws {
    // ...
    exclude aws.us-east-1.lambda.api -> aws.us-east-1.rds.bd where tag is not #resumen
  }
}
```

En las vistas de elementos, `include X -> Y with { title '...' }` sí funciona.

**Flujo:** `<-` es la respuesta. Hay más bloques: `alt`/`when`/`else`, `opt`, `loop`, `parallel` y `try`/`catch`.

```likec4
views {
  dynamic view busqueda-por-codigo {
    title 'Búsqueda por código (RNF-04)'
    variant sequence
    personal -> sistema.spa 'escribe el código'
    sistema.spa -> sistema.api 'GET /api/piezas?codigo='
    sistema.api -> sistema.bd 'busca por identificador'
    sistema.api <- sistema.bd 'pieza'
    sistema.spa <- sistema.api 'JSON'
  }
}
```

**Errores típicos:**
- Usar un tipo que no está en `spec.c4`.
- Un id con punto o con tilde.
- Una referencia corta que cruza de archivo.
- Una relación entre un padre y su propio hijo, que LikeC4 prohíbe.

## Qué entregable del curso sale de dónde

| Entregable | Sale de | Dónde vive |
|---|---|---|
| Diagrama de Componentes (Modelo de Implementación) | Vistas de componentes (nivel 3) | Este modelo |
| Diagrama de Despliegue | `deployment view` | Este modelo |
| Diagrama de Secuencias | Vista dinámica con `variant sequence` | Este modelo |
| Diagrama de Colaboración | La misma vista dinámica sin `variant`: muestra los pasos numerados sobre los elementos | Este modelo |
| Modelo de Base de Datos | Las migraciones SQL, que son la fuente de verdad | El código. Para el curso, un ER generado a partir de ellas, en `internals/insumos-para-entregables-curso/` |
| Diagrama de Clases con diccionario, Diagrama de Estados | Insumos que arma el arquitecto | `internals/insumos-para-entregables-curso/`, fuera de git |

Las vistas dinámicas son solo para los flujos que la infraestructura obliga a resolver de una forma concreta (informe, sección 4):
- importación por lotes;
- exportación en streaming;
- fotos (por token en la gratuita, por URL prefirmada en AWS);
- búsqueda semántica;
- respaldo.

No hace falta una por cada caso de uso.

## Flujo de trabajo (agentes y personas)

1. Lee las decisiones (las del lab y `../decisiones.md`) y las secciones 4 y 5 del informe antes de modelar algo nuevo. Si es de AWS, lee también `../aws/plataforma-aws.md`. Decide si lo nuevo es común o de una sola arquitectura, y ponle el tag que corresponda.
2. Edita el archivo del nivel que corresponde. Si de verdad hace falta un tipo nuevo, propónlo en `spec.c4`, no lo inventes en el modelo.
3. Valida con `--file` por cada archivo editado: `filteredErrors` tiene que ser 0. Si `totalErrors` es mayor que 0 pero tus archivos están limpios, el error es de otro archivo: avisa, no lo "arregles" a ciegas.
4. Mira la vista con `serve`: que se lea sin cruces absurdos y que nada quede suelto.
5. Haz un commit por cambio de modelo, con lo que cambió y por qué.

Las imágenes exportadas **no** se commitean: se regeneran desde el modelo.
