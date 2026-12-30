# syntax=docker/dockerfile:1
# R4 T541: imagen de svc-finance, como las de los otros servicios. Se construye desde la raíz del monorepo:
#   docker build -f apps/svc-finance/Dockerfile --target runtime .
# - runtime: el servicio, como usuario sin privilegios "node", solo con dependencias de producción.
# - migrate: aplica las migraciones de Prisma con sg_finance_migrator y termina.
# Ningún secreto entra en la imagen: llegan en ejecución por /run/secrets (constitución, principio V).

ARG NODE_IMAGE=node:24.24.0-trixie-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable
WORKDIR /repo

# --- Dependencias (capa reutilizable mientras no cambie el lockfile) ---
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile

# --- Compilación ---
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@spaceglobal/svc-finance..."
# Sin Nx aquí. Primero, en orden, los paquetes del monorepo de los que depende el servicio ("<app>^...", R2 T225);
# después se genera el cliente de Prisma (en el monorepo lo hace el target "generate" de Nx) y se compila.
RUN pnpm --filter "@spaceglobal/svc-finance^..." run build \
 && pnpm --filter "@spaceglobal/svc-finance" run generate \
 && pnpm --filter "@spaceglobal/svc-finance" run build
# Solo dependencias de producción, con los paquetes del monorepo copiados (no enlazados).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter "@spaceglobal/svc-finance" deploy --prod --legacy /out \
 && cp -r apps/svc-finance/dist /out/dist

# --- Migraciones ---
FROM base AS migrate
COPY --from=build --chown=root:root /repo /repo
WORKDIR /repo/apps/svc-finance
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# --- Servicio ---
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    MALLOC_ARENA_MAX=2
WORKDIR /app
# Los archivos pertenecen a root y son de solo lectura para "node": el proceso no puede modificar su código.
COPY --from=build --chown=root:root /out/package.json ./package.json
COPY --from=build --chown=root:root /out/node_modules ./node_modules
COPY --from=build --chown=root:root /out/dist ./dist
USER node
EXPOSE 3000
STOPSIGNAL SIGTERM
# Con tope de objetos, Node limpia antes y la memoria deja de crecer con el uso (ADR 0010).
CMD ["node", "--max-old-space-size=96", "--enable-source-maps", "dist/main.js"]
