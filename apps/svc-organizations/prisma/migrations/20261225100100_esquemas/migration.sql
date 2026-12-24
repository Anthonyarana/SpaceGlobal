-- R2 T125: esquemas propios de svc-organizations (constitución, principio III; data-model.md §2).
-- Se ejecuta como sg_organizations_migrator, dueño de la base (infrastructure/postgres/init-organizations.sh).
CREATE SCHEMA IF NOT EXISTS "organizacion";
CREATE SCHEMA IF NOT EXISTS "proveedores";

-- El servicio puede usar los esquemas, pero no crear objetos en ellos.
REVOKE ALL ON SCHEMA "organizacion" FROM PUBLIC;
REVOKE ALL ON SCHEMA "proveedores" FROM PUBLIC;
GRANT USAGE ON SCHEMA "organizacion" TO sg_organizations_app;
GRANT USAGE ON SCHEMA "proveedores" TO sg_organizations_app;
