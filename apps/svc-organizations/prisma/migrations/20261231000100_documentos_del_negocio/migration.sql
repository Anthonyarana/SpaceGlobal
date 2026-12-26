-- R2B T322: estados nuevos del expediente, documentos y decisiones (spec 003, FR-015 a FR-023).
-- Solo amplía reglas y agrega tablas: la versión anterior del servicio sigue funcionando.

ALTER TABLE "proveedores"."expediente" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "proveedores"."expediente" DROP CONSTRAINT "expediente_estado_ck";
ALTER TABLE "proveedores"."expediente"
  ADD CONSTRAINT "expediente_estado_ck" CHECK ("estado" IN (
    'PENDIENTE', 'EN_REVISION', 'CON_OBSERVACIONES', 'POR_DECIDIR', 'VERIFICADA', 'RECHAZADA', 'SUSPENDIDA'
  ));
ALTER TABLE "proveedores"."verificacion" DROP CONSTRAINT "verificacion_estado_ck";
ALTER TABLE "proveedores"."verificacion"
  ADD CONSTRAINT "verificacion_estado_ck" CHECK ("estado" IN (
    'PENDIENTE', 'EN_REVISION', 'CON_OBSERVACIONES', 'POR_DECIDIR', 'VERIFICADA', 'RECHAZADA', 'SUSPENDIDA'
  ));

CREATE TABLE "proveedores"."documento_proveedor" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expediente_id" UUID NOT NULL,
    "tipo" VARCHAR(30) NOT NULL,
    "archivo_id" UUID NOT NULL,
    "formato" VARCHAR(4) NOT NULL,
    "tamano" INTEGER NOT NULL,
    "huella" BYTEA NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'CARGADO',
    "cargado_por" UUID NOT NULL,
    "cargado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviado_en" TIMESTAMPTZ(6),
    "observacion_cifrada" BYTEA,
    "revisado_por" UUID,
    "revisado_en" TIMESTAMPTZ(6),

    CONSTRAINT "documento_proveedor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "proveedores"."decision_proveedor" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expediente_id" UUID NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "motivo_cifrado" BYTEA,
    "decidido_por" UUID NOT NULL,
    "decidido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decision_proveedor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "documento_proveedor_archivo_id_key" ON "proveedores"."documento_proveedor"("archivo_id");
-- Un solo documento vigente de cada tipo; los reemplazados se conservan aparte.
CREATE UNIQUE INDEX "documento_proveedor_vigente_key" ON "proveedores"."documento_proveedor"("expediente_id", "tipo")
  WHERE ((estado)::text <> 'REEMPLAZADO'::text);
CREATE INDEX "documento_proveedor_expediente_idx" ON "proveedores"."documento_proveedor"("expediente_id");
CREATE INDEX "decision_proveedor_expediente_idx" ON "proveedores"."decision_proveedor"("expediente_id", "decidido_en");

ALTER TABLE "proveedores"."documento_proveedor" ADD CONSTRAINT "documento_proveedor_expediente_id_fkey" FOREIGN KEY ("expediente_id") REFERENCES "proveedores"."expediente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "proveedores"."decision_proveedor" ADD CONSTRAINT "decision_proveedor_expediente_id_fkey" FOREIGN KEY ("expediente_id") REFERENCES "proveedores"."expediente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "proveedores"."documento_proveedor"
  ADD CONSTRAINT "documento_proveedor_tipo_ck" CHECK ("tipo" IN (
    'RUC', 'CEDULA', 'PASAPORTE', 'NOMBRAMIENTO', 'IDENTIDAD_REPRESENTANTE', 'DESIGNACION', 'IDENTIDAD_AUTORIDAD'
  )),
  ADD CONSTRAINT "documento_proveedor_formato_ck" CHECK ("formato" IN ('PDF', 'JPG', 'PNG')),
  ADD CONSTRAINT "documento_proveedor_tamano_ck" CHECK ("tamano" BETWEEN 1 AND 5242880),
  ADD CONSTRAINT "documento_proveedor_huella_ck" CHECK (octet_length("huella") = 32),
  ADD CONSTRAINT "documento_proveedor_estado_ck" CHECK ("estado" IN ('CARGADO', 'ENVIADO', 'APROBADO', 'OBSERVADO', 'REEMPLAZADO')),
  -- Lo que se envió tiene fecha de envío; lo cargado todavía no.
  ADD CONSTRAINT "documento_proveedor_envio_ck" CHECK (
    ("estado" = 'CARGADO' AND "enviado_en" IS NULL) OR ("estado" <> 'CARGADO' AND "enviado_en" IS NOT NULL)
  ),
  ADD CONSTRAINT "documento_proveedor_observacion_ck" CHECK ("estado" <> 'OBSERVADO' OR "observacion_cifrada" IS NOT NULL);

ALTER TABLE "proveedores"."decision_proveedor"
  ADD CONSTRAINT "decision_proveedor_tipo_ck" CHECK ("tipo" IN ('APROBADA', 'RECHAZADA', 'SUSPENDIDA', 'REACTIVADA')),
  -- Rechazar, suspender y reactivar exigen motivo (FR-021).
  ADD CONSTRAINT "decision_proveedor_motivo_ck" CHECK ("tipo" = 'APROBADA' OR "motivo_cifrado" IS NOT NULL);

-- Un documento que ya se envió es evidencia: no se borra, aunque el servicio tuviera un error.
CREATE FUNCTION "proveedores"."documento_enviado_no_se_borra"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."enviado_en" IS NOT NULL THEN
    RAISE EXCEPTION 'un documento enviado no se borra' USING ERRCODE = '23001';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER "documento_proveedor_no_borrar_enviado" BEFORE DELETE ON "proveedores"."documento_proveedor"
  FOR EACH ROW EXECUTE FUNCTION "proveedores"."documento_enviado_no_se_borra"();

REVOKE ALL ON "proveedores"."documento_proveedor", "proveedores"."decision_proveedor" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON "proveedores"."documento_proveedor" TO sg_organizations_app;
-- Solo inserción: las decisiones no se sobrescriben ni se borran.
GRANT SELECT, INSERT ON "proveedores"."decision_proveedor" TO sg_organizations_app;

-- Límite de cargas por cuenta y actividad nueva.
ALTER TABLE "organizacion"."intento_limitado" DROP CONSTRAINT "intento_limitado_accion_ck";
ALTER TABLE "organizacion"."intento_limitado"
  ADD CONSTRAINT "intento_limitado_accion_ck" CHECK ("accion" IN ('REGISTRO_EMPRESA', 'CORRECCION_RUC', 'CARGA_DOCUMENTO'));
ALTER TABLE "organizacion"."registro_actividad" DROP CONSTRAINT "registro_actividad_tipo_ck";
ALTER TABLE "organizacion"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_tipo_ck" CHECK ("tipo" IN (
    'EMPRESA_REGISTRADA', 'EMPRESA_CORREGIDA', 'RUC_CORREGIDO',
    'ESTABLECIMIENTO_REGISTRADO', 'ESTABLECIMIENTO_CORREGIDO', 'ESTABLECIMIENTO_DESACTIVADO', 'ESTABLECIMIENTO_REACTIVADO',
    'INVITACION_CREADA', 'INVITACION_CANCELADA', 'INVITACION_ACEPTADA', 'INVITACION_RECHAZADA',
    'ACCESO_RETIRADO', 'PAPEL_CAMBIADO', 'MIEMBRO_SALIO', 'VERIFICACION_CAMBIADA', 'LIMITE_ALCANZADO',
    'DOCUMENTO_CARGADO', 'DOCUMENTOS_ENVIADOS'
  ));
