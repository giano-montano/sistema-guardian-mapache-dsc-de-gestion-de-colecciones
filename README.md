# Sistema de Gestión y Digitalización de Colecciones Museográficas

Sistema del Museo de Artes y Tradiciones Populares «Luis Repetto Málaga». Lo hace el Grupo 11 (1INF47, PUCP, 2026-2).

**Estado:** prototipo base. Hay dos funcionalidades de ejemplo, completas de la BD a la pantalla: la autenticación con los usuarios y las piezas con su consulta. El resto lo construye el equipo siguiendo ese ejemplo.

## Empezar

Se necesitan Node 22, pnpm 10 y Docker.

```bash
pnpm install
pnpm db:up        # Postgres 18 con pgvector, en Docker
pnpm migrar
pnpm sembrar      # usuarios y piezas sintéticos
pnpm dev          # API en :8080 y SPA en http://localhost:5173
```

Para entrar, usa `admin`, `responsable`, `catalogador` o `consulta`, con la contraseña `desarrollo-local`. El detalle está en [`docs/desarrollo/local.md`](docs/desarrollo/local.md).

## Dónde está cada cosa

| Carpeta | Qué hay |
|---|---|
| `api/` | La API: Hono sobre Node 22, un componente por carpeta en `api/src/` (D-16) y las migraciones SQL en `api/migrations/` |
| `web/` | La SPA: React con Vite, React Router, TanStack Query y shadcn/ui |
| `esquemas/` | Los esquemas de zod que comparten la API y la SPA |
| `infra/aws-academico/` | Terraform y los scripts del despliegue en AWS Academy Learner Lab |
| `docs/desarrollo/` | **Guías para desarrollar**: [local](docs/desarrollo/local.md), [componentes](docs/desarrollo/componentes.md) y [reglas de implementación](docs/desarrollo/guia-implementacion.md) |
| `docs/architecture/` | La arquitectura: decisiones, los dos modelos C4 y la evidencia |
| `docs/curso/` | Los documentos del curso: la ERS (PDF) y el catálogo de requisitos con sus criterios de aceptación (CSV) |

## Para colaborar

Si trabajas con un agente de IA, el agente sigue [`AGENTS.md`](AGENTS.md). Lee [`CONTRIBUTING.md`](CONTRIBUTING.md): ahí están las ramas, los PR, las herramientas de calidad y las reglas que no se negocian. El CI/CD y el despliegue están en [`DEPLOYMENT.md`](DEPLOYMENT.md).
