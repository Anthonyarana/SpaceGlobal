-- R2 T132 y T134: límites por origen y por cuenta, y registro de actividad (data-model.md §2; research.md §8).

CREATE TABLE "organizacion"."limite_origen" (
    "origen_hash" BYTEA NOT NULL,
    "accion" VARCHAR(40) NOT NULL,
    "ventana_inicio" TIMESTAMPTZ(6) NOT NULL,
    "cantidad" INTEGER NOT NULL,

    CONSTRAINT "limite_origen_pkey" PRIMARY KEY ("origen_hash","accion","ventana_inicio")
);

CREATE TABLE "organizacion"."intento_limitado" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "accion" VARCHAR(30) NOT NULL,
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intento_limitado_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organizacion"."registro_actividad" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tipo" VARCHAR(40) NOT NULL,
    "actor_usuario_id" UUID,
    "empresa_id" UUID,
    "objeto_id" UUID,
    "motivo" VARCHAR(60),
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correlacion_id" UUID,
    "detalle" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "registro_actividad_pkey" PRIMARY KEY ("id")
);

-- FR-041 y FR-042: contar los intentos de las últimas 24 horas por cuenta y acción.
CREATE INDEX "intento_limitado_usuario_accion_ocurrido_idx" ON "organizacion"."intento_limitado"("usuario_id", "accion", "ocurrido_en");
CREATE INDEX "registro_actividad_empresa_ocurrido_idx" ON "organizacion"."registro_actividad"("empresa_id", "ocurrido_en");

-- T134: reglas de data-model.md que Prisma no expresa.
ALTER TABLE "organizacion"."limite_origen"
  ADD CONSTRAINT "limite_origen_origen_hash_longitud_ck" CHECK (octet_length("origen_hash") = 32),
  ADD CONSTRAINT "limite_origen_accion_ck" CHECK ("accion" IN ('VER_INVITACION')),
  ADD CONSTRAINT "limite_origen_cantidad_ck" CHECK ("cantidad" > 0);

ALTER TABLE "organizacion"."intento_limitado"
  ADD CONSTRAINT "intento_limitado_accion_ck" CHECK ("accion" IN ('REGISTRO_EMPRESA', 'CORRECCION_RUC'));

-- Tipos y motivos son códigos, nunca texto libre; el detalle es un objeto sin datos personales (FR-032, RN-014).
ALTER TABLE "organizacion"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_tipo_ck" CHECK ("tipo" IN (
    'EMPRESA_REGISTRADA', 'EMPRESA_CORREGIDA', 'RUC_CORREGIDO',
    'ESTABLECIMIENTO_REGISTRADO', 'ESTABLECIMIENTO_CORREGIDO', 'ESTABLECIMIENTO_DESACTIVADO', 'ESTABLECIMIENTO_REACTIVADO',
    'INVITACION_CREADA', 'INVITACION_CANCELADA', 'INVITACION_ACEPTADA', 'INVITACION_RECHAZADA',
    'ACCESO_RETIRADO', 'PAPEL_CAMBIADO', 'MIEMBRO_SALIO', 'VERIFICACION_CAMBIADA', 'LIMITE_ALCANZADO'
  )),
  ADD CONSTRAINT "registro_actividad_motivo_ck" CHECK ("motivo" IS NULL OR "motivo" ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT "registro_actividad_detalle_ck" CHECK (jsonb_typeof("detalle") = 'object');

-- T134: permisos de sg_organizations_app.
REVOKE ALL ON "organizacion"."limite_origen", "organizacion"."intento_limitado", "organizacion"."registro_actividad"
  FROM PUBLIC;
-- Contadores por ventana: se reservan, se devuelven y la limpieza diaria borra las ventanas vencidas.
GRANT SELECT, INSERT, UPDATE, DELETE ON "organizacion"."limite_origen" TO sg_organizations_app;
-- Un intento no se modifica; la limpieza diaria borra los de más de 24 horas (research.md §8).
GRANT SELECT, INSERT, DELETE ON "organizacion"."intento_limitado" TO sg_organizations_app;
-- Solo inserción: el registro no se modifica ni se borra (FR-032).
GRANT SELECT, INSERT ON "organizacion"."registro_actividad" TO sg_organizations_app;
