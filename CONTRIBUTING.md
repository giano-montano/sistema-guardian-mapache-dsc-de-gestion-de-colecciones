# Cómo colaborar

Guía para quienes escriben código en este repo, personas o agentes. Los agentes de IA siguen además [`AGENTS.md`](AGENTS.md), que trae el proceso paso a paso. Las guías de detalle están en [`docs/desarrollo/`](docs/desarrollo/), y el CI/CD y el despliegue en [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Ramas y PR

```
feature/<tema> ──PR──▶ dev ──PR de release──▶ main ──▶ despliegue en AWS
   (cada dev)          (integración, CI)      (lo desplegado)
```

1. Crea tu rama desde `dev` actualizada, con el nombre `feature/<componente>-<tema>`: `git switch dev && git pull && git switch -c feature/importacion-mapeo`.
2. Haz commits chicos, **en español**, que digan qué cambia y por qué: «Agrega la baja de adjuntos con motivo».
3. Antes de subir, corre `pnpm verificar` (lint, formato, tipos y pruebas; necesita `pnpm db:up`) y `/code-review` sobre el diff (en Codex, `/review`). La revisión con IA solo se salta por una razón: una entrega encima, o porque ya revisaste el código a mano.
4. Abre un PR hacia `dev`, con el formato de [`AGENTS.md`](AGENTS.md). El CI corre solo. Si queda en rojo, se arregla antes del merge.
5. Con el CI en verde, haces el merge tú (`gh pr checks --watch`, y después `gh pr merge --merge --delete-branch`). Si el PR solo cambia `docs/` o Markdown, el CI no corre y se mergea sin esperar. Si quieres otra mirada, pide una revisión en el PR.

**Acuerdos del equipo.** GitHub no puede forzarlos en este repo (privado y en el plan Free), así que dependen de nosotros (A-07):
- **Ningún merge con el CI en rojo.**
- **A `main` solo hace merge el arquitecto.** Ese merge despliega (A-08). Si necesitas que algo llegue al prototipo, avisa por el grupo.
- **A `dev` se llega solo por PR,** y cada uno mergea el suyo con el CI en verde. Sin revisión humana obligatoria. El CI corre también después del merge: si queda en rojo, quien hizo el merge lo arregla primero.

## Herramientas de calidad (D-29)

| Herramienta | Para qué | Comando |
|---|---|---|
| **ESLint** (con typescript-eslint) | Errores de código. Incluye reglas que usan los tipos | `pnpm lint` |
| **Prettier** | El formato. No se discute en los PR: lo decide Prettier | `pnpm format` (arregla) · `pnpm format:check` (verifica) |
| **TypeScript** | Tipos en los tres paquetes | `pnpm typecheck` |
| **Vitest** | Pruebas de la API, contra un Postgres real | `pnpm test` |
| Todo junto | Lo mismo que corre el CI | `pnpm verificar` |

**En el editor (VS Code):** instala las extensiones *ESLint* y *Prettier*, y activa «Format on Save» con Prettier como formateador. Los errores de ESLint aparecen mientras escribes.

**La regla de ESLint que más importa:** `no-floating-promises`. Una promesa sin `await` sigue corriendo después de responder, pero en Lambda y en Vercel la instancia se congela al responder, y ese trabajo se pierde sin dar error. Si de verdad no quieres esperar una promesa (por ejemplo, en un `onClick` de React), márcala con `void`: `void navegar("/piezas")`.

**Formato.** Prettier usa líneas de 120 caracteres. No formatea los Markdown ni `docs/`, que siguen el estilo de la documentación de arquitectura. ESLint y Prettier no revisan los componentes de shadcn/ui (`web/src/components/ui/`): son código generado.

## Convenciones

- **Idioma:** el dominio, los comentarios y los mensajes al usuario van en español, como las tablas del ER: `pieza`, `crearPieza`, «La pieza no existe». El código técnico genérico puede ir en inglés si es lo natural: `pool`, `handler`.
- **Componentes:** cada componente de la API es una carpeta de `api/src/` (D-16). Copia la forma del ejemplo, `piezas/` (ver [`docs/desarrollo/componentes.md`](docs/desarrollo/componentes.md)).
- **Migraciones:** son SQL plano y numerado en `api/migrations/`. **Una migración ya mergeada no se edita:** el cambio va en una nueva. La excepción es una que falló al desplegar (`DEPLOYMENT.md`).
- **Documentos del curso:** la ERS (PDF) y el catálogo de requisitos (CSV) están en `docs/curso/`, descargados tal cual del Drive del grupo. Cuando cambian en el Drive, quien lo note descarga los nuevos en el mismo formato y reemplaza los anteriores en un PR.
- **Dependencias nuevas:** se agregan con `pnpm --filter <paquete> add <dep>`, y el PR explica por qué hace falta. pnpm solo instala versiones con al menos 7 días de publicadas y no corre scripts de instalación, salvo los de la lista de `pnpm-workspace.yaml`.

## Reglas que no se negocian

- **Datos reales:** el Excel y las fotos del museo nunca entran al repo ni se le muestran a un agente de IA (RNF-18, Ley 29733). Para probar se usan datos sintéticos (`pnpm sembrar`).
- **Secretos:** solo en `api/.env` (local, fuera de git), en SSM (AWS) o en los secretos de GitHub. Nunca en el código, en un commit, en un log ni en el chat.
- **Toda escritura se audita en su misma transacción** (D-17). Ver [`docs/desarrollo/guia-implementacion.md`](docs/desarrollo/guia-implementacion.md).
- **El código respeta las reglas de la arquitectura gratuita**, aunque hoy corra en AWS (D-24). Están resumidas en la misma guía.
- **Las decisiones de arquitectura** se toman con el arquitecto y quedan escritas en `docs/architecture/` (D-xx, A-xx o G-xx). Una decisión cerrada no se reabre en un PR.
