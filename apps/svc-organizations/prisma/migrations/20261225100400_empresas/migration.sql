-- R2 T128 a T131 y T134: empresa, establecimiento, miembro e invitacion (data-model.md §2, "empresas").

CREATE TABLE "organizacion"."empresa" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "razon_social_cifrada" BYTEA NOT NULL,
    "pais_codigo" CHAR(2) NOT NULL,
    "tipo_contribuyente" VARCHAR(30) NOT NULL,
    "identificacion_cifrada" BYTEA NOT NULL,
    "identificacion_indice" BYTEA NOT NULL,
    "division_codigo" VARCHAR(8) NOT NULL,
    "ciudad_codigo" VARCHAR(8) NOT NULL,
    "direccion_cifrada" BYTEA NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "creada_por" UUID NOT NULL,
    "creada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organizacion"."establecimiento" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "empresa_id" UUID NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "pais_codigo" CHAR(2) NOT NULL,
    "division_codigo" VARCHAR(8) NOT NULL,
    "ciudad_codigo" VARCHAR(8) NOT NULL,
    "direccion_cifrada" BYTEA NOT NULL,
    "zona_horaria" VARCHAR(64) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_por" UUID NOT NULL,

    CONSTRAINT "establecimiento_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organizacion"."miembro" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "empresa_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "papel" VARCHAR(20) NOT NULL,
    "desde" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hasta" TIMESTAMPTZ(6),
    "motivo_fin" VARCHAR(20),
    "finalizado_por" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "miembro_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organizacion"."invitacion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "empresa_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "papel" VARCHAR(20) NOT NULL,
    "creada_por" UUID NOT NULL,
    "creada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(6) NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    "resuelta_en" TIMESTAMPTZ(6),
    "resuelta_por" UUID,

    CONSTRAINT "invitacion_pkey" PRIMARY KEY ("id")
);

-- FR-013 y SC-003: la identificación fiscal es única dentro de cada país, aunque lleguen registros a la vez.
CREATE UNIQUE INDEX "empresa_pais_identificacion_indice_key" ON "organizacion"."empresa"("pais_codigo", "identificacion_indice");
CREATE INDEX "establecimiento_empresa_id_idx" ON "organizacion"."establecimiento"("empresa_id");
CREATE INDEX "miembro_usuario_id_idx" ON "organizacion"."miembro"("usuario_id");
-- Una persona pertenece una sola vez a la vez a cada empresa; después de salir puede volver en una fila nueva.
CREATE UNIQUE INDEX "miembro_empresa_usuario_activo_key" ON "organizacion"."miembro"("empresa_id", "usuario_id") WHERE (hasta IS NULL);
CREATE UNIQUE INDEX "invitacion_token_hash_key" ON "organizacion"."invitacion"("token_hash");
-- FR-046: cancelar rápido las invitaciones pendientes de una administradora que deja de serlo.
-- La condición se escribe como la guarda PostgreSQL para una columna varchar, igual que en schema.prisma.
CREATE INDEX "invitacion_empresa_creadora_pendiente_idx" ON "organizacion"."invitacion"("empresa_id", "creada_por") WHERE ((estado)::text = 'PENDIENTE'::text);

-- La ciudad debe existir, ser de su provincia y de su país (FR-005); la zona del establecimiento, del país (FR-026).
ALTER TABLE "organizacion"."empresa" ADD CONSTRAINT "empresa_pais_codigo_division_codigo_ciudad_codigo_fkey" FOREIGN KEY ("pais_codigo", "division_codigo", "ciudad_codigo") REFERENCES "organizacion"."ciudad"("pais_codigo", "division_codigo", "codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."establecimiento" ADD CONSTRAINT "establecimiento_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "organizacion"."empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."establecimiento" ADD CONSTRAINT "establecimiento_pais_codigo_division_codigo_ciudad_codigo_fkey" FOREIGN KEY ("pais_codigo", "division_codigo", "ciudad_codigo") REFERENCES "organizacion"."ciudad"("pais_codigo", "division_codigo", "codigo") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."establecimiento" ADD CONSTRAINT "establecimiento_pais_codigo_zona_horaria_fkey" FOREIGN KEY ("pais_codigo", "zona_horaria") REFERENCES "organizacion"."pais_zona_horaria"("pais_codigo", "zona") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."miembro" ADD CONSTRAINT "miembro_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "organizacion"."empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organizacion"."invitacion" ADD CONSTRAINT "invitacion_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "organizacion"."empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- T134: reglas de data-model.md que Prisma no expresa.
ALTER TABLE "organizacion"."empresa"
  ADD CONSTRAINT "empresa_tipo_contribuyente_ck" CHECK (
    "tipo_contribuyente" IN ('PERSONA_NATURAL', 'EXTRANJERO_SIN_CEDULA', 'SOCIEDAD_PRIVADA', 'ENTIDAD_PUBLICA')
  ),
  -- Huella HMAC-SHA-256: 32 bytes. Datos cifrados: versión de clave + IV de 12 + etiqueta de 16, como mínimo.
  ADD CONSTRAINT "empresa_identificacion_indice_longitud_ck" CHECK (octet_length("identificacion_indice") = 32),
  ADD CONSTRAINT "empresa_razon_social_cifrada_ck" CHECK (octet_length("razon_social_cifrada") > 29),
  ADD CONSTRAINT "empresa_identificacion_cifrada_ck" CHECK (octet_length("identificacion_cifrada") > 29),
  ADD CONSTRAINT "empresa_direccion_cifrada_ck" CHECK (octet_length("direccion_cifrada") > 29),
  ADD CONSTRAINT "empresa_version_ck" CHECK ("version" >= 1),
  ADD CONSTRAINT "empresa_fechas_ck" CHECK ("actualizada_en" >= "creada_en");

ALTER TABLE "organizacion"."establecimiento"
  ADD CONSTRAINT "establecimiento_nombre_ck" CHECK (char_length(btrim("nombre")) BETWEEN 2 AND 120),
  ADD CONSTRAINT "establecimiento_direccion_cifrada_ck" CHECK (octet_length("direccion_cifrada") > 29),
  ADD CONSTRAINT "establecimiento_version_ck" CHECK ("version" >= 1),
  ADD CONSTRAINT "establecimiento_fechas_ck" CHECK ("actualizado_en" >= "creado_en");

ALTER TABLE "organizacion"."miembro"
  ADD CONSTRAINT "miembro_papel_ck" CHECK ("papel" IN ('ADMINISTRADORA', 'MIEMBRO')),
  ADD CONSTRAINT "miembro_motivo_fin_ck" CHECK ("motivo_fin" IS NULL OR "motivo_fin" IN ('RETIRADO', 'SALIO')),
  -- Mientras pertenece no hay fin; al cerrarse, constan cuándo, por qué y quién (no se borra: RN-013).
  ADD CONSTRAINT "miembro_fin_completo_ck" CHECK (
    ("hasta" IS NULL AND "motivo_fin" IS NULL AND "finalizado_por" IS NULL)
    OR ("hasta" IS NOT NULL AND "motivo_fin" IS NOT NULL AND "finalizado_por" IS NOT NULL)
  ),
  ADD CONSTRAINT "miembro_fechas_ck" CHECK ("hasta" IS NULL OR "hasta" >= "desde"),
  ADD CONSTRAINT "miembro_version_ck" CHECK ("version" >= 1);

ALTER TABLE "organizacion"."invitacion"
  ADD CONSTRAINT "invitacion_papel_ck" CHECK ("papel" IN ('ADMINISTRADORA', 'MIEMBRO')),
  ADD CONSTRAINT "invitacion_estado_ck" CHECK ("estado" IN ('PENDIENTE', 'ACEPTADA', 'RECHAZADA', 'CANCELADA')),
  ADD CONSTRAINT "invitacion_token_hash_longitud_ck" CHECK (octet_length("token_hash") = 32),
  -- 7 días exactos desde la creación (FR-017).
  ADD CONSTRAINT "invitacion_vence_en_ck" CHECK ("vence_en" = "creada_en" + INTERVAL '7 days'),
  -- Pendiente sin resolver; resuelta con fecha y responsable.
  ADD CONSTRAINT "invitacion_resolucion_ck" CHECK (
    ("estado" = 'PENDIENTE' AND "resuelta_en" IS NULL AND "resuelta_por" IS NULL)
    OR ("estado" <> 'PENDIENTE' AND "resuelta_en" IS NOT NULL AND "resuelta_por" IS NOT NULL)
  ),
  ADD CONSTRAINT "invitacion_fechas_ck" CHECK ("resuelta_en" IS NULL OR "resuelta_en" >= "creada_en");

-- T134: permisos de sg_organizations_app. Nada se borra: una empresa, un establecimiento, una pertenencia o una
-- invitación se cierran o cambian de estado (RN-013).
REVOKE ALL ON "organizacion"."empresa", "organizacion"."establecimiento", "organizacion"."miembro",
  "organizacion"."invitacion" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON "organizacion"."empresa" TO sg_organizations_app;
GRANT SELECT, INSERT, UPDATE ON "organizacion"."establecimiento" TO sg_organizations_app;
GRANT SELECT, INSERT, UPDATE ON "organizacion"."miembro" TO sg_organizations_app;
GRANT SELECT, INSERT, UPDATE ON "organizacion"."invitacion" TO sg_organizations_app;
