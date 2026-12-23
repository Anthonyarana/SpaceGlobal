#!/usr/bin/env bash
# Crea la base sg_identity y sus dos roles (data-model.md, "Permisos en PostgreSQL").
# - sg_identity_migrator: dueño de la base; crea y modifica tablas. Solo se usa al desplegar.
# - sg_identity_app: lo usa el servicio. Sus permisos por tabla los concede la migración de identidad.
#
# Lo ejecuta la imagen oficial de PostgreSQL desde /docker-entrypoint-initdb.d/ la primera vez que arranca,
# como superusuario. También sirve en la VM 3 ejecutándolo a mano con psql de superusuario.
# Las contraseñas se leen de archivos (secretos de Docker), nunca de variables escritas en el repositorio.
set -euo pipefail

MIGRATOR_PASSWORD_FILE="${IDENTITY_MIGRATOR_PASSWORD_FILE:-/run/secrets/identity-migrator-password}"
APP_PASSWORD_FILE="${IDENTITY_APP_PASSWORD_FILE:-/run/secrets/identity-app-password}"

for f in "$MIGRATOR_PASSWORD_FILE" "$APP_PASSWORD_FILE"; do
  if [[ ! -s "$f" ]]; then
    echo "init-identity: falta el archivo de contraseña $f" >&2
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

SELECT format('CREATE ROLE sg_identity_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'migrator_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sg_identity_migrator')
\gexec
SELECT format('ALTER ROLE sg_identity_migrator PASSWORD %L', :'migrator_password')
\gexec

SELECT format('CREATE ROLE sg_identity_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sg_identity_app')
\gexec
SELECT format('ALTER ROLE sg_identity_app PASSWORD %L', :'app_password')
\gexec

-- Límite de conexiones: la VM 1 tiene poca memoria y cada servicio usa su propio pool.
ALTER ROLE sg_identity_app CONNECTION LIMIT 20;
ALTER ROLE sg_identity_migrator CONNECTION LIMIT 5;

SELECT 'CREATE DATABASE sg_identity OWNER sg_identity_migrator ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'sg_identity')
\gexec

-- Nadie más se conecta a esta base (principio III: cada servicio, su base y sus credenciales).
REVOKE ALL ON DATABASE sg_identity FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE sg_identity TO sg_identity_migrator;
GRANT CONNECT ON DATABASE sg_identity TO sg_identity_app;

\connect sg_identity
-- El esquema public no se usa; el servicio trabaja solo en "identidad", que crea la primera migración.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO sg_identity_migrator;
GRANT CREATE ON SCHEMA public TO sg_identity_migrator;
SQL

echo "init-identity: base sg_identity y roles listos"
