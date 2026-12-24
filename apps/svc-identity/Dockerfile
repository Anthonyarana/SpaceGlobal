# syntax=docker/dockerfile:1
# T030: imagen de svc-identity. Se construye desde la raíz del monorepo:
#   docker build -f apps/svc-identity/Dockerfile --target runtime .
# - runtime: el servicio, como usuario sin privilegios "node", solo con dependencias de producción.
# - migrate: aplica las migraciones de Prisma con sg_identity_migrator y termina.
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
    pnpm install --offline --frozen-lockfile --filter "@spaceglobal/svc-identity..."
# Sin Nx aquí. Primero se compilan, en orden, los paquetes del monorepo de los que depende el servicio
# ("<app>^..." = sus dependencias, sin el servicio), así entran solos contracts, service-kit y los que se agreguen
# (R2 T225). Después se genera el cliente de Prisma (en el monorepo lo hace el target "generate" de Nx) y se compila.
RUN pnpm --filter "@spaceglobal/svc-identity^..." run build \
 && pnpm --filter "@spaceglobal/svc-identity" run generate \
 && pnpm --filter "@spaceglobal/svc-identity" run build
# Solo dependencias de producción, con los paquetes del monorepo copiados (no enlazados).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter "@spaceglobal/svc-identity" deploy --prod --legacy /out \
 && cp -r apps/svc-identity/dist /out/dist

# --- Migraciones ---
FROM base AS migrate
COPY --from=build --chown=root:root /repo /repo
WORKDIR /repo/apps/svc-identity
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# --- Servicio ---
FROM ${NODE_IMAGE} AS runtime
# MALLOC_ARENA_MAX: Argon2 reserva 19 MiB por cálculo en los hilos de libuv; con las arenas por defecto de glibc
# esa memoria queda retenida y el proceso se acerca al límite de 256 MB (plan.md, Constraints).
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
CMD ["node", "--enable-source-maps", "dist/main.js"]
