-- R2 T126 y T134: tablas del catálogo geográfico (data-model.md §2, "catálogo"; research.md §2 y §3).
-- Los datos los carga la migración siguiente desde packages/geo; la aplicación solo los lee.

CREATE TABLE "organizacion"."catalogo_version" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "pais_codigo" CHAR(2) NOT NULL,
    "fuente" VARCHAR(200) NOT NULL,
    "titulo" VARCHAR(300) NOT NULL,
    "fecha_corte" DATE NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "archivo_sha256" CHAR(64) NOT NULL,
    "cargado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalogo_version_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organizacion"."pais" (
    "codigo" CHAR(2) NOT NULL,
    "clave_nombre" VARCHAR(60) NOT NULL,
    "clave_division" VARCHAR(20) NOT NULL,
    "clave_identificacion" VARCHAR(20) NOT NULL,
    "habilitado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pais_pkey" PRIMARY KEY ("codigo")
);

CREATE TABLE "organizacion"."pais_zona_horaria" (
    "pais_codigo" CHAR(2) NOT NULL,
    "zona" VARCHAR(64) NOT NULL,

    CONSTRAINT "pais_zona_horaria_pkey" PRIMARY KEY ("pais_codigo","zona")
);

CREATE TABLE "organizacion"."division" (
    "pais_codigo" CHAR(2) NOT NULL,
    "codigo" VARCHAR(8) NOT NULL,
    "nombre_oficial" VARCHAR(150) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "zona_horaria_propuesta" VARCHAR(64) NOT NULL,
    "catalogo_version_id" UUID NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "division_pkey" PRIMARY KEY ("pais_codigo","codigo")
);

CREATE TABLE "organizacion"."ciudad" (
    "pais_codigo" CHAR(2) NOT NULL,
    "codigo" VARCHAR(8) NOT NULL,
    "division_codigo" VARCHAR(8) NOT NULL,
    "nombre_oficial" VARCHAR(150) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "cabecera_nombre_oficial" TEXT NOT NULL,
    "cabecera_nombre" TEXT NOT NULL,
    "catalogo_version_id" UUID NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ciudad_pkey" PRIMARY KEY ("pais_codigo","codigo")
);

-- Destino de las claves foráneas de empresa y establecimiento: la ciudad debe ser de su provincia y de su país.
CREATE UNIQUE INDEX "ciudad_pais_division_codigo_key" ON "organizacion"."ciudad"("pais_codigo", "division_codigo", "codigo");

ALTER TABLE "organizacion"."catalogo_version" ADD CONSTRAINT "catalogo_version_pais_codigo_fkey" FOREIGN KEY ("pais_codigo") REFERENCES "organizacion"."pais"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."pais_zona_horaria" ADD CONSTRAINT "pais_zona_horaria_pais_codigo_fkey" FOREIGN KEY ("pais_codigo") REFERENCES "organizacion"."pais"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."division" ADD CONSTRAINT "division_pais_codigo_fkey" FOREIGN KEY ("pais_codigo") REFERENCES "organizacion"."pais"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
-- La zona propuesta debe ser una zona del país (FR-026).
ALTER TABLE "organizacion"."division" ADD CONSTRAINT "division_pais_codigo_zona_horaria_propuesta_fkey" FOREIGN KEY ("pais_codigo", "zona_horaria_propuesta") REFERENCES "organizacion"."pais_zona_horaria"("pais_codigo", "zona") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."division" ADD CONSTRAINT "division_catalogo_version_id_fkey" FOREIGN KEY ("catalogo_version_id") REFERENCES "organizacion"."catalogo_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."ciudad" ADD CONSTRAINT "ciudad_pais_codigo_division_codigo_fkey" FOREIGN KEY ("pais_codigo", "division_codigo") REFERENCES "organizacion"."division"("pais_codigo", "codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."ciudad" ADD CONSTRAINT "ciudad_catalogo_version_id_fkey" FOREIGN KEY ("catalogo_version_id") REFERENCES "organizacion"."catalogo_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- T134: reglas de data-model.md que Prisma no expresa. PostgreSQL decide (principio IV).
ALTER TABLE "organizacion"."pais"
  ADD CONSTRAINT "pais_codigo_ck" CHECK ("codigo" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "pais_clave_division_ck" CHECK ("clave_division" IN ('provincia', 'departamento', 'estado')),
  ADD CONSTRAINT "pais_clave_nombre_ck" CHECK (length("clave_nombre") > 0),
  ADD CONSTRAINT "pais_clave_identificacion_ck" CHECK (length("clave_identificacion") > 0);

ALTER TABLE "organizacion"."catalogo_version"
  ADD CONSTRAINT "catalogo_version_archivo_sha256_ck" CHECK ("archivo_sha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "organizacion"."pais_zona_horaria"
  ADD CONSTRAINT "pais_zona_horaria_zona_ck" CHECK ("zona" ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)+$');

ALTER TABLE "organizacion"."division"
  ADD CONSTRAINT "division_codigo_ck" CHECK ("codigo" ~ '^[0-9A-Z]{1,8}$'),
  ADD CONSTRAINT "division_nombres_ck" CHECK (length(btrim("nombre")) > 0 AND length(btrim("nombre_oficial")) > 0);

ALTER TABLE "organizacion"."ciudad"
  ADD CONSTRAINT "ciudad_codigo_ck" CHECK ("codigo" ~ '^[0-9A-Z]{1,8}$'),
  ADD CONSTRAINT "ciudad_nombres_ck" CHECK (
    length(btrim("nombre")) > 0 AND length(btrim("nombre_oficial")) > 0
    AND length(btrim("cabecera_nombre")) > 0 AND length(btrim("cabecera_nombre_oficial")) > 0
  );

-- T134: la aplicación solo LEE el catálogo; lo cambian únicamente las migraciones (sg_organizations_migrator).
REVOKE ALL ON "organizacion"."catalogo_version", "organizacion"."pais", "organizacion"."pais_zona_horaria",
  "organizacion"."division", "organizacion"."ciudad" FROM PUBLIC;
GRANT SELECT ON "organizacion"."catalogo_version" TO sg_organizations_app;
GRANT SELECT ON "organizacion"."pais" TO sg_organizations_app;
GRANT SELECT ON "organizacion"."pais_zona_horaria" TO sg_organizations_app;
GRANT SELECT ON "organizacion"."division" TO sg_organizations_app;
GRANT SELECT ON "organizacion"."ciudad" TO sg_organizations_app;
