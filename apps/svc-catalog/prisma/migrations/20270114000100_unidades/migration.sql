-- R3 T423 (spec 004, FR-004 y FR-006): las unidades físicas de equipos y mobiliario. Cada una tiene un código único
-- dentro del negocio, sin distinguir mayúsculas. No se borran. Los movimientos y sus estados llegan en la fase 5.
CREATE TABLE "catalogo"."unidad_inventario" (
  "id"                 uuid NOT NULL DEFAULT gen_random_uuid(),
  "recurso_id"         uuid NOT NULL,
  -- Copia del negocio del recurso, para que el código sea único en todo el negocio.
  "empresa_id"         uuid NOT NULL,
  "establecimiento_id" uuid NOT NULL,
  "codigo"             varchar(40) NOT NULL,
  -- El código en minúsculas.
  "codigo_clave"       varchar(80) NOT NULL,
  -- Lugar en la lista del recurso; no cambia al cambiar el código.
  "numero"             integer NOT NULL,
  "creado_en"          timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "unidad_inventario_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "unidad_inventario_codigo_ck" CHECK (char_length("codigo") >= 1),
  CONSTRAINT "unidad_inventario_numero_ck" CHECK ("numero" >= 1),
  CONSTRAINT "unidad_inventario_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "unidad_inventario_empresa_id_codigo_clave_key"
  ON "catalogo"."unidad_inventario" ("empresa_id", "codigo_clave");
CREATE UNIQUE INDEX "unidad_inventario_recurso_id_numero_key"
  ON "catalogo"."unidad_inventario" ("recurso_id", "numero");

GRANT SELECT, INSERT, UPDATE ON "catalogo"."unidad_inventario" TO sg_catalog_app;
