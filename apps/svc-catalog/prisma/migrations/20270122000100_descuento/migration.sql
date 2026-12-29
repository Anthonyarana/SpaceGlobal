-- R4 T510 (spec 005, FR-005 y FR-022): el descuento de hora ociosa de una oferta: un porcentaje, unos días (1 es lunes)
-- y una franja (inicio y duración en minutos, hora del reloj del lugar). O están los cuatro o no hay descuento. Los
-- permisos de la tabla ya alcanzan a las columnas nuevas.
ALTER TABLE "catalogo"."oferta_recurso"
  ADD COLUMN "descuento_porcentaje" smallint,
  ADD COLUMN "descuento_dias"       smallint[] NOT NULL DEFAULT '{}',
  ADD COLUMN "descuento_inicio"     smallint,
  ADD COLUMN "descuento_duracion"   smallint,
  ADD CONSTRAINT "oferta_recurso_descuento_ck" CHECK (
    ("descuento_porcentaje" IS NULL AND "descuento_inicio" IS NULL AND "descuento_duracion" IS NULL
      AND cardinality("descuento_dias") = 0)
    OR (
      "descuento_porcentaje" IS NOT NULL AND "descuento_inicio" IS NOT NULL AND "descuento_duracion" IS NOT NULL
      AND "descuento_porcentaje" BETWEEN 5 AND 50
      AND "descuento_inicio" BETWEEN 0 AND 1410 AND "descuento_inicio" % 30 = 0
      AND "descuento_duracion" BETWEEN 30 AND 1440 AND "descuento_duracion" % 30 = 0
      AND cardinality("descuento_dias") BETWEEN 1 AND 7
      AND "descuento_dias" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
    )
  );
