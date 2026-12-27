-- R3 T406 (spec 004, FR-030 y FR-035): nombre público del negocio y sus nombres anteriores.
-- El historial solo admite insertar: el servicio no puede cambiarlo ni borrarlo. El perfil no se borra.
CREATE SCHEMA "catalogo";

CREATE TABLE "catalogo"."perfil_publico" (
  "empresa_id"     uuid NOT NULL,
  "nombre_publico" varchar(80) NOT NULL,
  "version"        integer NOT NULL DEFAULT 1,
  "actualizado_en" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "perfil_publico_pkey" PRIMARY KEY ("empresa_id"),
  CONSTRAINT "perfil_publico_nombre_ck" CHECK (char_length("nombre_publico") >= 2),
  CONSTRAINT "perfil_publico_version_ck" CHECK ("version" >= 1)
);

CREATE TABLE "catalogo"."nombre_publico_historial" (
  "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
  "empresa_id" uuid NOT NULL,
  "nombre"     varchar(80) NOT NULL,
  -- Sin clave foránea: la cuenta está en svc-identity.
  "usuario_id" uuid NOT NULL,
  "desde"      timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "nombre_publico_historial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "nombre_publico_historial_empresa_id_fkey" FOREIGN KEY ("empresa_id")
    REFERENCES "catalogo"."perfil_publico" ("empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "nombre_publico_historial_empresa_id_idx" ON "catalogo"."nombre_publico_historial" ("empresa_id", "desde");

GRANT USAGE ON SCHEMA "catalogo" TO sg_catalog_app;
GRANT SELECT, INSERT, UPDATE ON "catalogo"."perfil_publico" TO sg_catalog_app;
GRANT SELECT, INSERT ON "catalogo"."nombre_publico_historial" TO sg_catalog_app;
