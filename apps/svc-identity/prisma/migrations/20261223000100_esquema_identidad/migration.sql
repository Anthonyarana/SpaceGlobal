-- T010: esquema propio de svc-identity (constitución, principio III).
-- La migración se ejecuta como sg_identity_migrator, dueño de la base (infrastructure/postgres/init-identity.sh).
CREATE SCHEMA IF NOT EXISTS "identidad";

-- El servicio puede usar el esquema, pero no crear objetos en él.
REVOKE ALL ON SCHEMA "identidad" FROM PUBLIC;
GRANT USAGE ON SCHEMA "identidad" TO sg_identity_app;
