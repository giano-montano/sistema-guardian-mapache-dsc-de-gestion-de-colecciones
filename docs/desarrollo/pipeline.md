# El pipeline: cómo funciona y cómo mejorarlo

El pipeline es **lo indispensable**, a propósito: el equipo lo va mejorando. Esta guía explica qué hay y deja ideas ordenadas por valor.

## Qué hay

| Workflow | Cuándo corre | Qué hace | Usa AWS |
|---|---|---|---|
| **CI** (`.github/workflows/ci.yml`) | En cada PR hacia `dev` o `main`, y en cada push a `dev` | Instala, revisa el lint (ESLint), el formato (Prettier) y los tipos, corre las pruebas contra un Postgres 18 con pgvector (contenedor de servicio) y compila la SPA y el paquete de la Lambda | No |
| **CD** (`.github/workflows/cd.yml`) | En cada push a `main`, o a mano (*Run workflow*) | Verifica las credenciales del lab y corre `infra/aws-academico/desplegar.sh` | Sí, con las credenciales de la sesión del lab (A-07) |
| `backup.yml` | Desactivado | Respaldo de la gratuita (D-14). No aplica a la AWS académica | — |

Detalles que importan:
- **Si cambian solo `docs/` o archivos Markdown, no corre nada.** Así se ahorran minutos.
- **Un push nuevo a la misma rama cancela el CI anterior.** Los despliegues nunca se cancelan ni corren dos a la vez.
- **El repo es privado: tiene 2 000 minutos de Actions al mes.** Un CI completo toma unos pocos minutos.
- **El CD hace lo mismo que `desplegar.sh` en una máquina local.** Si algo falla en el CD, se puede reproducir a mano.
- **Sin protección de rama** (repo privado en el plan Free), «CI en verde antes del merge» es un acuerdo del equipo (`CONTRIBUTING.md`).

## Cómo cambiarlo

- Los workflows son YAML en `.github/workflows/`. Un cambio en el CI se prueba en el mismo PR que lo cambia: el CI corre con la versión del PR.
- Un cambio en el CD solo se prueba al desplegar. Si es grande, avisa al arquitecto antes del merge a `main`.
- **Nunca pongas secretos en el YAML.** Los de AWS los carga `cargar-credenciales.sh`; los demás viven en SSM.
- Si un paso nuevo necesita una herramienta, fija su versión, como se hace con Terraform en `cd.yml`.

## Ideas para mejorarlo

Ordenadas por lo que aportan contra lo que cuestan. Cada una es un PR chico.

| Idea | Qué gana | Costo y cuidados |
|---|---|---|
| **Pruebas de punta a punta con Playwright** (inicio de sesión, buscar, crear y dar de baja una pieza) contra `pnpm build` + `node.ts` en el CI | Atrapa errores de la SPA que los tipos no ven (ya pasó: un caché de sesión que devolvía al login) | ~1-2 min más por corrida. Playwright baja un Chromium: cachearlo |
| **Dependabot o Renovate** para las dependencias y las GitHub Actions | Mantiene las versiones al día con PR chicos | Respeta `minimumReleaseAge` de pnpm. Agrupar las actualizaciones menores para no llenar de PR |
| **Validar los modelos C4 en el CI** cuando cambia `docs/architecture/**/c4` | Un modelo roto no llega a `dev` | Un job aparte con `npx likec4@1.59.4 validate`, con su propio filtro de rutas |
| **Que el CD corra el CI primero** (`workflow_call`) | Un push directo a `main` no despliega código sin verificar | Duplica minutos en cada release. Vale la pena si alguien empieza a hacer push directo a `main` |
| **`terraform plan` en los PR que tocan `infra/`** | Ver qué va a cambiar antes del merge | Necesita credenciales del lab en el CI, que hoy no tiene a propósito (A-07). Se puede correr a mano: `TF_VAR_...=... terraform plan` |
| **Pruebas de rendimiento** de la búsqueda por código con 20 000 piezas contra RNF-04 (3 s, D-27) | Cuidar el margen medido en el lab | Corre contra el prototipo desplegado, a mano, no en cada PR |
| **Cachear el build de la SPA y de la API** entre corridas | Ahorra unos segundos | Hoy es rápido. Solo si el CI se vuelve lento |
| **Protección de rama** | El CI en verde pasa a ser obligatorio | Necesita un repo público o un plan pago. Lo decide el arquitecto (reabre A-07) |
