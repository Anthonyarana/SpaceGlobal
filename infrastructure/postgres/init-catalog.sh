#!/usr/bin/env bash
# R3 T403: crea la base sg_catalog y sus dos roles, como init-catalog.sh.
# - sg_catalog_migrator: dueño de la base; crea y modifica tablas. Solo se usa al desplegar.
# - sg_catalog_app: lo usa el servicio. Sus permisos por tabla los concede la migración (Fase 5).
#
# Se puede repetir sin daño, igual que init-identity.sh: los roles y la base se crean solo si no existen, las
# contraseñas se vuelven a fijar y los permisos se conceden de nuevo. No toca las otras bases ni sus roles.
#
# Lo ejecuta la imagen oficial de PostgreSQL desde /docker-entrypoint-initdb.d/ la primera vez que arranca con el
# volumen vacío. Con un volumen que ya tiene datos, se ejecuta a mano: `pnpm db:init:catalog`
# En la VM 3, con psql de superusuario.
# Las contraseñas se leen de archivos (secretos de Docker), nunca de variables escritas en el repositorio.
set -euo pipefail

MIGRATOR_PASSWORD_FILE="${CATALOG_MIGRATOR_PASSWORD_FILE:-/run/secrets/catalog-migrator-password}"
APP_PASSWORD_FILE="${CATALOG_APP_PASSWORD_FILE:-/run/secrets/catalog-app-password}"

for f in "$MIGRATOR_PASSWORD_FILE" "$APP_PASSWORD_FILE"; do
  if [[ ! -s "$f" ]]; then
    echo "init-catalog: falta el archivo de contraseña $f" >&2
    exit 1
  fi
done

MIGRATOR_PASSWORD="$(tr -d '\r\n' < "$MIGRATOR_PASSWORD_FILE")"
APP_PASSWORD="$(tr -d '\r\n' < "$APP_PASSWORD_FILE")"

# Las contraseñas viajan como variables de psql (:'var'), que psql escapa como literales SQL.
psql -v ON_ERROR_STOP=1 \
  --username "${POSTGRES_USER:-postgres}" \
  --dbname "${POSTGRES_DB:-postgres}" \
  --set=migrator_password="$MIGRATOR_PASSWORD" \
  --set=app_password="$APP_PASSWORD" <<'SQL'
SET password_encryption = 'scram-sha-256';

SELECT format('CREATE ROLE sg_catalog_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'migrator_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sg_catalog_migrator')
\gexec
SELECT format('ALTER ROLE sg_catalog_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'migrator_password')
\gexec

SELECT format('CREATE ROLE sg_catalog_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sg_catalog_app')
\gexec
SELECT format('ALTER ROLE sg_catalog_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'app_password')
\gexec

-- Límite de conexiones: la VM 1 tiene poca memoria y cada servicio usa su propio pool.
ALTER ROLE sg_catalog_app CONNECTION LIMIT 20;
ALTER ROLE sg_catalog_migrator CONNECTION LIMIT 5;

SELECT 'CREATE DATABASE sg_catalog OWNER sg_catalog_migrator ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'sg_catalog')
\gexec

-- Nadie más se conecta a esta base (principio III: cada servicio, su base y sus credenciales).
REVOKE ALL ON DATABASE sg_catalog FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE sg_catalog TO sg_catalog_migrator;
GRANT CONNECT ON DATABASE sg_catalog TO sg_catalog_app;

-- Las bases de mantenimiento no las usa ningún servicio: sin este paso, cualquier rol con LOGIN podría entrar a
-- "postgres" y "template1" porque PostgreSQL concede CONNECT a PUBLIC. El superusuario no se ve afectado.
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;

\connect sg_catalog
-- El esquema public no se usa; el servicio trabaja en "catalogo", que crea la primera migración.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO sg_catalog_migrator;
GRANT CREATE ON SCHEMA public TO sg_catalog_migrator;
SQL

echo "init-catalog: base sg_catalog y roles listos"
