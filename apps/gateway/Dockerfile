# syntax=docker/dockerfile:1
# T031: gateway Nginx con la web compilada. Se construye desde la raíz del monorepo:
#   docker build -f apps/gateway/Dockerfile .
# El certificado TLS no entra en la imagen: llega por /run/secrets/tls.crt y tls.key.

ARG NODE_IMAGE=node:24.24.0-trixie-slim
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.6-alpine

FROM ${NODE_IMAGE} AS web
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@spaceglobal/web..."
# Primero, en orden, los paquetes del monorepo de los que depende la web ("<app>^..."), y después la web (R2 T225).
RUN pnpm --filter "@spaceglobal/web^..." run build && pnpm --filter "@spaceglobal/web" run build

FROM ${NGINX_IMAGE} AS runtime
# Se reemplaza la configuración por defecto; las plantillas del arranque no se usan.
USER root
RUN rm -f /etc/nginx/conf.d/default.conf
COPY --chown=root:root apps/gateway/nginx.conf /etc/nginx/nginx.conf
COPY --from=web --chown=root:root /repo/apps/web/dist /usr/share/nginx/html
USER 101
EXPOSE 8080 8443
