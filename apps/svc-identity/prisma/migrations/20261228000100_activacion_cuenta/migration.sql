-- R2B T308 (spec 003, FR-009): enlace de activación de una cuenta interna. Agrega una tabla y amplía los límites por origen.
CREATE TABLE "identidad"."activacion_cuenta" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "creada_por" UUID,
    "creada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(6) NOT NULL,
    "usada_en" TIMESTAMPTZ(6),
    "anulada_en" TIMESTAMPTZ(6),
    CONSTRAINT "activacion_cuenta_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "activacion_cuenta_usuario_id_fkey" FOREIGN KEY ("usuario_id")
      REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "activacion_cuenta_token_hash_ck" CHECK (octet_length("token_hash") = 32),
    -- 48 horas exactas; un enlace termina usado o anulado, nunca las dos cosas.
    CONSTRAINT "activacion_cuenta_vence_en_ck" CHECK ("vence_en" = "creada_en" + INTERVAL '48 hours'),
    CONSTRAINT "activacion_cuenta_fin_ck" CHECK ("usada_en" IS NULL OR "anulada_en" IS NULL)
);

CREATE UNIQUE INDEX "activacion_cuenta_token_hash_key" ON "identidad"."activacion_cuenta"("token_hash");
CREATE INDEX "activacion_cuenta_usuario_id_idx" ON "identidad"."activacion_cuenta"("usuario_id");
-- Generar un enlace obliga a anular el anterior: solo uno sin usar ni anular por cuenta.
CREATE UNIQUE INDEX "activacion_cuenta_una_vigente_key" ON "identidad"."activacion_cuenta"("usuario_id")
  WHERE "usada_en" IS NULL AND "anulada_en" IS NULL;

REVOKE ALL ON "identidad"."activacion_cuenta" FROM PUBLIC;
-- El servicio no puede cambiar de dueño, huella ni vencimiento: solo marcar el final. DELETE es de la limpieza.
GRANT SELECT, INSERT, DELETE ON "identidad"."activacion_cuenta" TO sg_identity_app;
GRANT UPDATE ("usada_en", "anulada_en") ON "identidad"."activacion_cuenta" TO sg_identity_app;

-- Solo una cuenta interna se activa con enlace.
CREATE FUNCTION "identidad"."activacion_solo_internos"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT "tipo_usuario" FROM "identidad"."usuario" WHERE "id" = NEW."usuario_id") IS DISTINCT FROM 'INTERNO' THEN
    RAISE EXCEPTION 'solo una cuenta interna se activa con un enlace' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "activacion_solo_internos" BEFORE INSERT ON "identidad"."activacion_cuenta"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."activacion_solo_internos"();

-- El límite por origen también cuenta los intentos de activación.
ALTER TABLE "identidad"."limite_origen"
  DROP CONSTRAINT "limite_origen_accion_ck",
  ADD CONSTRAINT "limite_origen_accion_ck" CHECK ("accion" IN ('ACCESO_FALLIDO', 'REGISTRO', 'ACTIVACION'));
