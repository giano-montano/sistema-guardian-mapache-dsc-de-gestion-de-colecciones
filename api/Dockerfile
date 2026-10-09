# Una sola imagen para Cloud Run y Render (AGENTS.md). Contexto de build: la raíz del repo.
#   docker build -f api/Dockerfile --build-arg GIT_SHA=$(git rev-parse --short HEAD) -t mapache-lab-api .
# ENTRYPOINT node + CMD dist/index.js: así Cloud Run Jobs reemplaza solo los args (dist/job.js <lote>).

FROM node:22-slim AS build
WORKDIR /app
# Todos los package.json del monorepo: npm ci valida el lockfile contra cada workspace.
COPY package.json package-lock.json tsconfig.base.json ./
COPY api/package.json api/
COPY bench/package.json bench/
COPY tools/package.json tools/
COPY worker/package.json worker/
RUN npm ci -w api --include-workspace-root=false --no-audit --no-fund
COPY api/tsconfig.json api/
COPY api/src api/src
RUN npm run build -w api

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY bench/package.json bench/
COPY tools/package.json tools/
COPY worker/package.json worker/
RUN npm ci -w api --include-workspace-root=false --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/api/dist api/dist
COPY api/migrations api/migrations
ARG GIT_SHA=dev
ENV GIT_SHA=$GIT_SHA
WORKDIR /app/api
USER node
EXPOSE 8080
ENTRYPOINT ["node"]
CMD ["dist/index.js"]
