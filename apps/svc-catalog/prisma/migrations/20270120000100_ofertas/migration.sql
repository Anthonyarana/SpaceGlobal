-- R3 T442 (spec 004, FR-020 a FR-025 y FR-042): la oferta de cada recurso y el registro de lo que se publica. Las
-- fechas van al milisegundo: el cursor del catálogo las compara tal como salieron.
CREATE TABLE "catalogo"."oferta_recurso" (
  "id"             uuid NOT NULL DEFAULT gen_random_uuid(),
  "recurso_id"     uuid NOT NULL,
  "titulo"         varchar(120) NOT NULL,
  "condiciones"    varchar(2000),
  -- Precio final por hora y por unidad, con impuestos.
  "precio"         numeric(10, 2) NOT NULL,
  "moneda"         char(3) NOT NULL,
  "minimo_horas"   integer NOT NULL,
  "cancelacion"    varchar(10) NOT NULL,
  "estado"         varchar(10) NOT NULL DEFAULT 'DRAFT',
  -- La primera vez que se publicó: ordena el catálogo y no cambia al pausar y volver.
  "publicada_en"   timestamptz(3),
  "version"        integer NOT NULL DEFAULT 1,
  "creado_en"      timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actualizado_en" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "oferta_recurso_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "oferta_recurso_recurso_id_key" UNIQUE ("recurso_id"),
  CONSTRAINT "oferta_recurso_titulo_ck" CHECK (char_length("titulo") >= 2),
  CONSTRAINT "oferta_recurso_precio_ck" CHECK ("precio" > 0),
  CONSTRAINT "oferta_recurso_moneda_ck" CHECK ("moneda" = 'USD'),
  CONSTRAINT "oferta_recurso_minimo_ck" CHECK ("minimo_horas" BETWEEN 1 AND 24),
  CONSTRAINT "oferta_recurso_cancelacion_ck" CHECK ("cancelacion" IN ('FLEXIBLE', 'MODERATE', 'STRICT')),
  CONSTRAINT "oferta_recurso_estado_ck" CHECK ("estado" IN ('DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED')),
  CONSTRAINT "oferta_recurso_publicada_ck" CHECK ("estado" <> 'PUBLISHED' OR "publicada_en" IS NOT NULL),
  CONSTRAINT "oferta_recurso_version_ck" CHECK ("version" >= 1),
  CONSTRAINT "oferta_recurso_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- El catálogo lee de la más reciente a la más antigua, solo lo publicado.
CREATE INDEX "oferta_recurso_publicadas_idx" ON "catalogo"."oferta_recurso" ("publicada_en" DESC, "id" DESC)
  WHERE "estado" = 'PUBLISHED';

-- Quién y cuándo: publicar, pausar, cambiar precios y el logo. "recurso_id" va vacío en lo del logo.
CREATE TABLE "catalogo"."registro_cambio" (
  "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
  "empresa_id" uuid NOT NULL,
  "recurso_id" uuid,
  "accion"     varchar(20) NOT NULL,
  "detalle"    jsonb,
  "usuario_id" uuid NOT NULL,
  "creado_en"  timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "registro_cambio_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "registro_cambio_accion_ck" CHECK ("accion" IN
    ('OFFER_SAVED', 'PRICE_CHANGED', 'PUBLISHED', 'PAUSED', 'AUTO_PAUSED', 'LOGO_SET', 'LOGO_REMOVED')),
  CONSTRAINT "registro_cambio_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "registro_cambio_empresa_id_idx" ON "catalogo"."registro_cambio" ("empresa_id", "creado_en");

CREATE FUNCTION "catalogo"."registro_de_solo_insercion"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El registro de cambios no se edita ni se borra' USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER "registro_cambio_fijo" BEFORE UPDATE OR DELETE ON "catalogo"."registro_cambio"
  FOR EACH ROW EXECUTE FUNCTION "catalogo"."registro_de_solo_insercion"();
CREATE TRIGGER "registro_cambio_no_se_vacia" BEFORE TRUNCATE ON "catalogo"."registro_cambio"
  FOR EACH STATEMENT EXECUTE FUNCTION "catalogo"."registro_de_solo_insercion"();

GRANT SELECT, INSERT, UPDATE ON "catalogo"."oferta_recurso" TO sg_catalog_app;
GRANT SELECT, INSERT ON "catalogo"."registro_cambio" TO sg_catalog_app;
