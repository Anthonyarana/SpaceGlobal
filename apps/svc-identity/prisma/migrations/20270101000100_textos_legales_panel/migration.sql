-- R2B fase 6B (spec 003, FR-039 a FR-043): textos legales desde el panel.

-- El texto sin publicar vive aparte: lo que lee el registro, /terminos y la API pública es solo "documento_legal".
CREATE TABLE "identidad"."borrador_legal" (
  "tipo" VARCHAR(20) NOT NULL,
  "idioma" VARCHAR(35) NOT NULL,
  "contenido" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "actualizado_por" UUID NOT NULL,
  "actualizado_en" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "borrador_legal_pkey" PRIMARY KEY ("tipo", "idioma"),
  -- La declaración de mayoría de edad no se edita desde el panel.
  CONSTRAINT "borrador_legal_tipo_ck" CHECK ("tipo" IN ('TERMINOS', 'PRIVACIDAD')),
  CONSTRAINT "borrador_legal_contenido_ck" CHECK (length("contenido") BETWEEN 1 AND 20000),
  CONSTRAINT "borrador_legal_actualizado_por_fkey" FOREIGN KEY ("actualizado_por")
    REFERENCES "identidad"."usuario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Quién publicó y cuándo. Nulos en las versiones que entraron por migración.
ALTER TABLE "identidad"."documento_legal"
  ADD COLUMN "publicado_por" UUID,
  ADD COLUMN "publicado_en" TIMESTAMPTZ(6),
  ADD CONSTRAINT "documento_legal_publicado_por_fkey" FOREIGN KEY ("publicado_por")
    REFERENCES "identidad"."usuario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "identidad"."borrador_legal" TO sg_identity_app;
GRANT INSERT ON "identidad"."documento_legal" TO sg_identity_app;

-- Una versión publicada y una constancia no se cambian ni se borran, sea quien sea el que escriba.
CREATE FUNCTION "identidad"."fila_inmutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'lo publicado y las constancias no se cambian ni se borran' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "documento_legal_inmutable" BEFORE UPDATE OR DELETE ON "identidad"."documento_legal"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."fila_inmutable"();
CREATE TRIGGER "documento_legal_sin_vaciar" BEFORE TRUNCATE ON "identidad"."documento_legal"
  FOR EACH STATEMENT EXECUTE FUNCTION "identidad"."fila_inmutable"();
CREATE TRIGGER "consentimiento_inmutable" BEFORE UPDATE OR DELETE ON "identidad"."consentimiento"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."fila_inmutable"();
CREATE TRIGGER "consentimiento_sin_vaciar" BEFORE TRUNCATE ON "identidad"."consentimiento"
  FOR EACH STATEMENT EXECUTE FUNCTION "identidad"."fila_inmutable"();

-- El servicio solo publica términos y avisos, siempre con autor y fecha.
CREATE FUNCTION "identidad"."documento_legal_publicacion"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'sg_identity_app'
     AND (NEW."tipo" NOT IN ('TERMINOS', 'PRIVACIDAD') OR NEW."publicado_por" IS NULL OR NEW."publicado_en" IS NULL) THEN
    RAISE EXCEPTION 'solo se publican términos y avisos, con su autor' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "documento_legal_publicacion" BEFORE INSERT ON "identidad"."documento_legal"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."documento_legal_publicacion"();

-- Permiso reservado al administrador general.
INSERT INTO "identidad"."permiso" ("codigo", "descripcion", "reservado")
VALUES ('TEXTOS_LEGALES_ADMINISTRAR', 'Escribir y publicar los términos y el aviso de privacidad.', TRUE);
ALTER TABLE "identidad"."rol_permiso" DISABLE TRIGGER "rol_permiso_protegido";
INSERT INTO "identidad"."rol_permiso" ("rol_id", "permiso_id")
SELECT r."id", p."id" FROM "identidad"."rol" r, "identidad"."permiso" p
 WHERE r."codigo" = 'ADMIN_GENERAL' AND p."codigo" = 'TEXTOS_LEGALES_ADMINISTRAR';
ALTER TABLE "identidad"."rol_permiso" ENABLE TRIGGER "rol_permiso_protegido";
