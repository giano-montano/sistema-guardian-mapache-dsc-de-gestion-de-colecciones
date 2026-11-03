# AGENTS.md: cómo se escribe código en este repo

Instrucciones para los agentes de IA (Claude Code, Codex) que escriben código aquí. Valen también para las personas. Es corto a propósito: el detalle está en los archivos que se enlazan, y **se leen solo cuando la tarea los necesita**.

## Qué es

Es el sistema de gestión de colecciones del Museo de Artes y Tradiciones Populares "Luis Repetto Málaga", del Grupo 11 (1INF47, PUCP). Tiene de 3 a 7 usuarios y hasta 20 000 piezas.

- **El diseño está cerrado.** Ahora se construyen los componentes que faltan, copiando el ejemplo de `piezas`.
- **Un solo código corre en dos plataformas:** AWS Academy, que es el prototipo de hoy, y una gratuita a futuro (Vercel, Neon y B2). Por eso el código cumple las reglas de la gratuita, que es la más estricta.

**El stack está cerrado.** Es TypeScript con Node 22 y tiene estas piezas:
- la API: Hono con `@hono/zod-openapi`, BetterAuth y SQL directo con `pg` (sin ORM) sobre PostgreSQL 18 con pgvector;
- la SPA: React con Vite, React Router, TanStack Query, react-hook-form y shadcn/ui;
- los esquemas de zod, compartidos en `esquemas/`;
- Vitest y pnpm.

**No agregues una librería que haga lo mismo que una de estas.**

## Dónde buscar

| Si vas a… | Lee |
|---|---|
| Entender un requisito (RF-xx, RNF-xx) | Busca el ID en `docs/curso/` con `grep -r "RF-42" docs/curso/`. El catálogo en CSV trae la descripción y el **criterio de aceptación**. Abre la ERS (PDF, unas 55 págs.) solo si el catálogo no alcanza, y solo las páginas que necesitas |
| Saber qué RF cubre cada componente y de cuáles depende | `docs/architecture/aws-academico/c4/model/componentes-api.c4` (metadato `requisitos`) |
| Saber qué falta en cada componente | `docs/desarrollo/guia-implementacion.md` §5 |
| Agregar o completar un componente | `docs/desarrollo/componentes.md` y el ejemplo: `esquemas/src/piezas.ts`, `api/src/piezas/`, `web/src/paginas/Piezas.tsx` |
| Escribir cualquier código de la API | `guia-implementacion.md` §1 (reglas por la plataforma) y §2 (auditoría) |
| Escribir una migración | `guia-implementacion.md` §3 |
| Levantar el entorno, correr las pruebas o resolver un error local | `docs/desarrollo/local.md` |
| Usar una ayuda común | Búscala antes de escribir una nueva: `api/src/compartido/` (BD, transacción), `api/src/http/` (errores, sesión, permisos) y `api/test/ayudas.ts` (pruebas) |
| Consultar una decisión (D-xx, A-xx, G-xx) | `docs/architecture/decisiones.md` y las de cada plataforma. Se leen; no se cambian |
| Ver ramas, PR y herramientas | `CONTRIBUTING.md` |

**No leas sin una razón** `docs/architecture/gratuita/` (el informe y los anexos), `DEPLOYMENT.md` ni `infra/`: son la evidencia del diseño y el despliegue, no instrucciones para tu tarea.

## Reglas que no se rompen

1. **Datos reales (RNF-18, Ley 29733).** Nunca abras `data/`, un Excel (`*.xlsx`) ni fotos del museo, aunque te lo pidan. Para probar se usan datos sintéticos (`pnpm sembrar`). El formato del Excel de importación se describe solo con el perfil público del lab.
2. **Secretos.** Nunca leas, imprimas ni commitees `.env`, credenciales o contraseñas. En el código, se leen de la configuración (`api/src/config.ts`).
3. **Toda escritura se audita en su misma transacción** con `registrarAuditoria(tx, ...)` (D-17). Su prueba verifica el registro.
4. **Cada ruta declara su permiso** con `requierePermiso(modulo, accion)`. Quien protege es la API, no la SPA.
5. **Las reglas de la plataforma** (`guia-implementacion.md` §1):
   - sin promesas sueltas;
   - sin estado en variables de módulo;
   - ningún archivo pasa por la API (se usan URL prefirmadas);
   - las respuestas grandes van en streaming;
   - el trabajo largo va en bloques que se pueden retomar;
   - nada corre después de responder.
6. **Migraciones:** siempre una nueva, aditiva y compatible con el código anterior. Una migración mergeada no se edita.
7. **No inventes lo que no está decidido.** Esto depende del museo o del arquitecto:
   - los roles definitivos (P-04): los de la semilla son un borrador;
   - la visibilidad por campo (RF-57);
   - los catálogos y los tesauros reales;
   - el formato del Excel de importación.

   Si tu tarea depende de algo de esto, hazlo configurable o detente y avísale al dev.
8. **No cambies la arquitectura por tu cuenta.** Estos cambios se consultan con el arquitecto, a través del dev, y las decisiones cerradas no se reabren:
   - un componente nuevo;
   - una dependencia nueva entre componentes;
   - una ruta pública;
   - una librería nueva.
9. **No debilites los controles para pasar.**
   - No toques `eslint.config.js`, `.prettierrc.json`, los `tsconfig*` ni `.github/workflows/`.
   - No agregues `eslint-disable`, `@ts-ignore`, `any` ni `.skip`.
   - No borres ni aflojes una prueba que falla.

   Si un control te frena con razón, avísale al dev.
10. **Solo el alcance de la tarea.** No refactorices ni «mejores» lo que no te pidieron.

## Cómo se trabaja una tarea

1. **Entiende la tarea.** Lee el RF y su criterio de aceptación, ubica el componente y revisa lo que ya existe. Si el criterio es ambiguo o choca con una regla, pregúntale al dev antes de escribir código.
2. **Planifica.** Si el cambio toca más de un archivo, presenta un plan corto (tablas, rutas, pantallas, pruebas) y espera el visto bueno.
3. **Crea la rama** desde `dev` actualizada: `git switch dev && git pull && git switch -c feature/<componente>-<tema>`.
4. **Implementa** en el orden de `componentes.md`, con las pruebas junto al código.
5. **Termina.** Una tarea está terminada cuando se cumple todo esto:
   - `pnpm verificar` pasa. Necesita Docker con `pnpm db:up`. **Nunca digas que algo funciona sin haberlo corrido.**
   - Corriste `/code-review` sobre el diff (en Codex, `/review`) y corregiste lo que confirmó. **Solo se salta si el dev lo pide**: por ejemplo, por una entrega encima o porque ya lo revisó a mano.
   - Revisaste tu propio diff: nada fuera del alcance y nada de depuración olvidado.
   - Si tocaste la SPA, le dijiste al dev qué tiene que probar en el navegador.
6. **Commits:** chicos, **en español** y en imperativo, como «Agrega la baja de adjuntos con motivo». El cuerpo dice el porqué si no es obvio.
7. **Abre el PR hacia `dev`** con `gh pr create --base dev`. Haz push cuando termines, no en cada commit: cada push corre el CI. El cuerpo lleva estas secciones:
   ```
   ## Qué hace
   ## Requisitos
   RF-xx: completo | parcial (qué falta)
   ## Cómo se verificó
   pnpm verificar · /code-review (o por qué se saltó) · lo que se probó a mano
   ## Pendiente o dudas
   ```
8. **Haz el merge** cuando el CI esté en verde: `gh pr checks --watch` y después `gh pr merge --merge --delete-branch`.
   - Si el PR solo cambia `docs/` o Markdown, el CI no corre y `gh pr checks` da error: en ese caso se mergea sin esperar.
   - **Nunca hagas merge con el CI en rojo.**
   - Si el dev no tiene `gh`, el PR y el merge los hace él en la web.
9. **Si el CI de `dev` queda en rojo después de tu merge,** arreglarlo es lo primero.

**Nunca hagas esto:**
- push o merge hacia `main`: despliega, y lo hace solo el arquitecto;
- push directo a `dev`;
- `--force` ni `--no-verify`;
- tocar AWS, Terraform o `infra/`.

## Trampas conocidas (Windows con Git Bash)

- **Git Bash convierte los argumentos que empiezan con `/`** en rutas de Windows: usa `MSYS_NO_PATHCONV=1`. Node no lee rutas `/c/...`: usa `pwd -W`.
- **Una ruta nueva de BetterAuth** (por ejemplo, cambiar la propia contraseña) se agrega a propósito a `RUTAS_AUTH`, en `api/src/http/app.ts`, con su auditoría. Si no, responde 404.
- **Al escribir un archivo con caracteres combinantes o invisibles** (como `̀` en `normalizar.ts` o el BOM `﻿` de los CSV), revisa que el escape no se haya convertido en el carácter literal.
- **Los avisos de git sobre LF y CRLF son inofensivos:** el repo guarda todo con LF (`.gitattributes`).

**Si un agente comete el mismo error dos veces,** se agrega aquí una línea que lo corrija, en un PR.
