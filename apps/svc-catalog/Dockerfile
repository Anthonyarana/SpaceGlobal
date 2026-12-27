# syntax=docker/dockerfile:1
# R3 T404: imagen de svc-catalog, como la de svc-organizations. Se construye desde la raíz del monorepo:
#   docker build -f apps/svc-catalog/Dockerfile --target runtime .
# - runtime: el servicio, como usuario sin privilegios "node", solo con dependencias de producción.
# - migrate: aplica las migraciones de Prisma con sg_catalog_migrator y termina.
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
    pnpm install --offline --frozen-lockfile --filter "@spaceglobal/svc-catalog..."
# Sin Nx aquí. Primero, en orden, los paquetes del monorepo de los que depende el servicio ("<app>^...", R2 T225);
# después se genera el cliente de Prisma (en el monorepo lo hace el target "generate" de Nx) y se compila.
RUN pnpm --filter "@spaceglobal/svc-catalog^..." run build \
 && pnpm --filter "@spaceglobal/svc-catalog" run generate \
 && pnpm --filter "@spaceglobal/svc-catalog" run build
# Solo dependencias de producción, con los paquetes del monorepo copiados (no enlazados).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter "@spaceglobal/svc-catalog" deploy --prod --legacy /out \
 && cp -r apps/svc-catalog/dist /out/dist

# --- Migraciones ---
FROM base AS migrate
COPY --from=build --chown=root:root /repo /repo
WORKDIR /repo/apps/svc-catalog
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# --- Servicio ---
FROM ${NODE_IMAGE} AS runtime
# MALLOC_MMAP_THRESHOLD_: sin él, glibc se queda con la memoria usada para abrir cada foto (unos 290 MB de 384). Con
# él, cada bloque grande vuelve al sistema al liberarlo (R3 T414, ADR 0011).
ENV NODE_ENV=production \
    PORT=3000 \
    MALLOC_ARENA_MAX=2 \
    MALLOC_MMAP_THRESHOLD_=131072
WORKDIR /app
# Los archivos pertenecen a root y son de solo lectura para "node": el proceso no puede modificar su código.
COPY --from=build --chown=root:root /out/package.json ./package.json
COPY --from=build --chown=root:root /out/node_modules ./node_modules
COPY --from=build --chown=root:root /out/dist ./dist
# R3 T411: el volumen de fotos toma de aquí su dueño la primera vez que se monta.
RUN install -d -o node -g node -m 0700 /data/photos
USER node
# sharp trae un binario por sistema: si no funciona dentro de la imagen, que falle aquí y no al subir la primera foto.
RUN node -e "require('sharp')({create:{width:1,height:1,channels:3,background:'#000'}}).webp().toBuffer().catch((e)=>{console.error(e);process.exit(1)})"
EXPOSE 3000
STOPSIGNAL SIGTERM
# El servicio usa unos 41 MB de objetos. Con tope de 96, Node limpia antes y la memoria deja de crecer con el uso (ADR 0010).
# --max-semi-space-size=8: con muchas fotos vistas a la vez, Node reservaba más de 100 MB de espacio temporal (ADR 0011).
CMD ["node", "--max-old-space-size=96", "--max-semi-space-size=8", "--enable-source-maps", "dist/main.js"]
