-- R2 T133 y T134: expediente y verificación, esquema proveedores (data-model.md §2; FR-029, FR-030).
-- expediente.empresa_id no tiene clave foránea: empresa está en otro esquema (principio III). Se crean juntos.

CREATE TABLE "proveedores"."expediente" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "empresa_id" UUID NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expediente_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "proveedores"."verificacion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expediente_id" UUID NOT NULL,
    "estado" VARCHAR(20) NOT NULL,
    "responsable_tipo" VARCHAR(10) NOT NULL,
    "responsable_usuario_id" UUID,
    "motivo" VARCHAR(60) NOT NULL,
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verificacion_pkey" PRIMARY KEY ("id")
);

-- Un expediente por empresa.
CREATE UNIQUE INDEX "expediente_empresa_id_key" ON "proveedores"."expediente"("empresa_id");
CREATE INDEX "verificacion_expediente_ocurrido_idx" ON "proveedores"."verificacion"("expediente_id", "ocurrido_en");

ALTER TABLE "proveedores"."verificacion" ADD CONSTRAINT "verificacion_expediente_id_fkey" FOREIGN KEY ("expediente_id") REFERENCES "proveedores"."expediente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- T134: reglas de data-model.md que Prisma no expresa.
ALTER TABLE "proveedores"."expediente"
  ADD CONSTRAINT "expediente_estado_ck" CHECK ("estado" IN ('PENDIENTE', 'VERIFICADA', 'RECHAZADA'));

ALTER TABLE "proveedores"."verificacion"
  ADD CONSTRAINT "verificacion_estado_ck" CHECK ("estado" IN ('PENDIENTE', 'VERIFICADA', 'RECHAZADA')),
  ADD CONSTRAINT "verificacion_responsable_tipo_ck" CHECK ("responsable_tipo" IN ('SISTEMA', 'USUARIO')),
  -- El sistema no tiene cuenta; una persona sí (FR-030).
  ADD CONSTRAINT "verificacion_responsable_ck" CHECK (
    ("responsable_tipo" = 'SISTEMA' AND "responsable_usuario_id" IS NULL)
    OR ("responsable_tipo" = 'USUARIO' AND "responsable_usuario_id" IS NOT NULL)
  ),
  ADD CONSTRAINT "verificacion_motivo_ck" CHECK ("motivo" ~ '^[A-Z][A-Z0-9_]*$');

-- T134: permisos de sg_organizations_app.
REVOKE ALL ON "proveedores"."expediente", "proveedores"."verificacion" FROM PUBLIC;
-- El expediente cambia de estado (vuelve a PENDIENTE al corregir el RUC, FR-043).
GRANT SELECT, INSERT, UPDATE ON "proveedores"."expediente" TO sg_organizations_app;
-- Solo inserción: el historial no se sobrescribe ni se borra (FR-030).
GRANT SELECT, INSERT ON "proveedores"."verificacion" TO sg_organizations_app;
