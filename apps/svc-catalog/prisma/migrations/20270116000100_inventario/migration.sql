-- R3 T428 (spec 004, FR-005, FR-006 y FR-042): los movimientos de inventario. El historial es de solo inserción: ni el
-- servicio ni quien migra lo editan o borran. Solo se puede quitar la nota, que va aparte y no se copia en otro sitio.
ALTER TABLE "catalogo"."unidad_inventario" ADD COLUMN "retirado_en" timestamptz(6);

CREATE TABLE "catalogo"."movimiento_inventario" (
  "id"         uuid NOT NULL,
  "recurso_id" uuid NOT NULL,
  "empresa_id" uuid NOT NULL,
  "tipo"       varchar(20) NOT NULL,
  "sentido"    varchar(10),
  "motivo"     varchar(30) NOT NULL,
  "cantidad"   integer NOT NULL,
  "elegidas"   boolean NOT NULL,
  "destino_id" uuid,
  "con_nota"   boolean NOT NULL,
  "usuario_id" uuid NOT NULL,
  "creado_en"  timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "movimiento_inventario_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "movimiento_inventario_cantidad_ck" CHECK ("cantidad" >= 1),
  -- Cada tipo con los motivos que tienen sentido (los mismos que el contrato).
  CONSTRAINT "movimiento_inventario_motivo_ck" CHECK (
    ("tipo" = 'ENTRY' AND "motivo" IN ('PURCHASE', 'RETURN', 'OTHER'))
    OR ("tipo" = 'EXIT' AND "motivo" IN ('RETURN', 'OTHER'))
    OR ("tipo" = 'WRITE_OFF' AND "motivo" IN ('DAMAGE', 'LOSS', 'OBSOLETE', 'OTHER'))
    OR ("tipo" = 'ADJUSTMENT' AND "motivo" IN ('COUNT_CORRECTION', 'OTHER'))
    OR ("tipo" = 'TRANSFER' AND "motivo" IN ('RELOCATION', 'OTHER'))
  ),
  CONSTRAINT "movimiento_inventario_sentido_ck" CHECK (
    ("tipo" = 'ADJUSTMENT' AND "sentido" IS NOT NULL AND "sentido" IN ('ADD', 'REMOVE'))
    OR ("tipo" <> 'ADJUSTMENT' AND "sentido" IS NULL)
  ),
  CONSTRAINT "movimiento_inventario_destino_ck" CHECK (("tipo" = 'TRANSFER') = ("destino_id" IS NOT NULL)),
  CONSTRAINT "movimiento_inventario_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "movimiento_inventario_recurso_id_idx" ON "catalogo"."movimiento_inventario" ("recurso_id", "creado_en");

CREATE TABLE "catalogo"."movimiento_unidad" (
  "movimiento_id" uuid NOT NULL,
  "unidad_id"     uuid NOT NULL,
  -- Dónde estaba la unidad.
  "origen_id"     uuid NOT NULL,
  CONSTRAINT "movimiento_unidad_pkey" PRIMARY KEY ("movimiento_id", "unidad_id"),
  CONSTRAINT "movimiento_unidad_movimiento_id_fkey" FOREIGN KEY ("movimiento_id")
    REFERENCES "catalogo"."movimiento_inventario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movimiento_unidad_unidad_id_fkey" FOREIGN KEY ("unidad_id")
    REFERENCES "catalogo"."unidad_inventario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "catalogo"."nota_movimiento" (
  "movimiento_id" uuid NOT NULL,
  "texto"         varchar(300) NOT NULL,
  CONSTRAINT "nota_movimiento_pkey" PRIMARY KEY ("movimiento_id"),
  CONSTRAINT "nota_movimiento_movimiento_id_fkey" FOREIGN KEY ("movimiento_id")
    REFERENCES "catalogo"."movimiento_inventario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE FUNCTION "catalogo"."historial_de_solo_insercion"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El historial de inventario no se edita ni se borra' USING ERRCODE = 'restrict_violation';
END
$$;

CREATE TRIGGER "movimiento_inventario_fijo" BEFORE UPDATE OR DELETE ON "catalogo"."movimiento_inventario"
  FOR EACH ROW EXECUTE FUNCTION "catalogo"."historial_de_solo_insercion"();
CREATE TRIGGER "movimiento_inventario_no_se_vacia" BEFORE TRUNCATE ON "catalogo"."movimiento_inventario"
  FOR EACH STATEMENT EXECUTE FUNCTION "catalogo"."historial_de_solo_insercion"();
CREATE TRIGGER "movimiento_unidad_fijo" BEFORE UPDATE OR DELETE ON "catalogo"."movimiento_unidad"
  FOR EACH ROW EXECUTE FUNCTION "catalogo"."historial_de_solo_insercion"();
CREATE TRIGGER "movimiento_unidad_no_se_vacia" BEFORE TRUNCATE ON "catalogo"."movimiento_unidad"
  FOR EACH STATEMENT EXECUTE FUNCTION "catalogo"."historial_de_solo_insercion"();
-- La nota se quita, pero no se cambia por otra.
CREATE TRIGGER "nota_movimiento_fija" BEFORE UPDATE ON "catalogo"."nota_movimiento"
  FOR EACH ROW EXECUTE FUNCTION "catalogo"."historial_de_solo_insercion"();

GRANT SELECT, INSERT ON "catalogo"."movimiento_inventario" TO sg_catalog_app;
GRANT SELECT, INSERT ON "catalogo"."movimiento_unidad" TO sg_catalog_app;
GRANT SELECT, INSERT, DELETE ON "catalogo"."nota_movimiento" TO sg_catalog_app;
