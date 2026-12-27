-- R3 T417 (spec 004, FR-002, FR-003, FR-006 y FR-024): recursos del negocio, sus datos de espacio y sus fotos.
-- El negocio y el establecimiento están en sg_organizations: aquí solo sus ids. Un recurso no se borra: se archiva.
CREATE TABLE "catalogo"."categoria_recurso" (
  "codigo" varchar(40) NOT NULL,
  "clase"  varchar(20) NOT NULL,
  "nombre" varchar(60) NOT NULL,
  "orden"  integer NOT NULL,
  CONSTRAINT "categoria_recurso_pkey" PRIMARY KEY ("codigo"),
  CONSTRAINT "categoria_recurso_clase_ck"
    CHECK ("clase" IN ('SPACE', 'EQUIPMENT', 'FURNITURE', 'LOGISTICS', 'TECHNICAL_STAFF'))
);

-- La lista de la spec, "Qué se puede publicar". Se amplía con otra migración.
INSERT INTO "catalogo"."categoria_recurso" ("codigo", "clase", "nombre", "orden") VALUES
  ('ROOM', 'SPACE', 'Sala', 1),
  ('OFFICE', 'SPACE', 'Oficina', 2),
  ('AUDITORIUM', 'SPACE', 'Auditorio', 3),
  ('EVENT_HALL', 'SPACE', 'Salón de eventos', 4),
  ('TERRACE', 'SPACE', 'Terraza', 5),
  ('COURT', 'SPACE', 'Cancha', 6),
  ('PROJECTOR', 'EQUIPMENT', 'Proyector', 7),
  ('SPEAKER', 'EQUIPMENT', 'Parlante', 8),
  ('SCREEN', 'EQUIPMENT', 'Pantalla', 9),
  ('MICROPHONE', 'EQUIPMENT', 'Micrófono', 10),
  ('CHAIR', 'FURNITURE', 'Sillas', 11),
  ('TABLE', 'FURNITURE', 'Mesas', 12),
  ('TENT', 'FURNITURE', 'Carpas', 13),
  ('STAGE', 'FURNITURE', 'Tarimas', 14),
  ('TRANSPORT', 'LOGISTICS', 'Transporte', 15),
  ('SETUP', 'LOGISTICS', 'Montaje y desmontaje', 16),
  ('SOUND_TECHNICIAN', 'TECHNICAL_STAFF', 'Sonidista', 17),
  ('LIGHTING_TECHNICIAN', 'TECHNICAL_STAFF', 'Iluminador', 18);

CREATE TABLE "catalogo"."recurso" (
  "id"                 uuid NOT NULL DEFAULT gen_random_uuid(),
  "empresa_id"         uuid NOT NULL,
  "establecimiento_id" uuid NOT NULL,
  "clase"              varchar(20) NOT NULL,
  "categoria_codigo"   varchar(40) NOT NULL,
  "nombre"             varchar(120) NOT NULL,
  "descripcion"        varchar(2000) NOT NULL,
  -- Cuántos se atienden a la vez: solo servicios y personal (fase 4).
  "cantidad"           integer,
  "pais"               char(2) NOT NULL,
  "zona_horaria"       varchar(64) NOT NULL,
  "version"            integer NOT NULL DEFAULT 1,
  "archivado_en"       timestamptz(6),
  "creado_en"          timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actualizado_en"     timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recurso_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurso_nombre_ck" CHECK (char_length("nombre") >= 2),
  CONSTRAINT "recurso_descripcion_ck" CHECK (char_length("descripcion") >= 2),
  CONSTRAINT "recurso_cantidad_ck" CHECK ("cantidad" BETWEEN 1 AND 1000),
  CONSTRAINT "recurso_version_ck" CHECK ("version" >= 1),
  CONSTRAINT "recurso_categoria_codigo_fkey" FOREIGN KEY ("categoria_codigo")
    REFERENCES "catalogo"."categoria_recurso" ("codigo") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "recurso_empresa_id_idx" ON "catalogo"."recurso" ("empresa_id", "creado_en");

CREATE TABLE "catalogo"."espacio_detalle" (
  "recurso_id" uuid NOT NULL,
  "aforo"      integer NOT NULL,
  "area_m2"    numeric(10, 2),
  "piso"       varchar(20),
  CONSTRAINT "espacio_detalle_pkey" PRIMARY KEY ("recurso_id"),
  CONSTRAINT "espacio_detalle_aforo_ck" CHECK ("aforo" >= 1),
  CONSTRAINT "espacio_detalle_area_ck" CHECK ("area_m2" > 0),
  CONSTRAINT "espacio_detalle_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "catalogo"."caracteristica_recurso" (
  "recurso_id" uuid NOT NULL,
  "orden"      integer NOT NULL,
  "clave"      varchar(60) NOT NULL,
  "valor"      varchar(120),
  CONSTRAINT "caracteristica_recurso_pkey" PRIMARY KEY ("recurso_id", "orden"),
  CONSTRAINT "caracteristica_recurso_orden_ck" CHECK ("orden" BETWEEN 1 AND 20),
  CONSTRAINT "caracteristica_recurso_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- "id" lo crea el navegador (repetir una subida no la duplica). "archivo_id" lo crea el servicio y da nombre a los
-- archivos del volumen: así nadie puede escribir sobre los de otro eligiendo un id.
CREATE TABLE "catalogo"."foto_recurso" (
  "id"                uuid NOT NULL,
  "recurso_id"        uuid NOT NULL,
  "archivo_id"        uuid NOT NULL,
  "orden"             integer NOT NULL,
  "texto_alternativo" varchar(160) NOT NULL DEFAULT '',
  "ancho"             integer NOT NULL,
  "alto"              integer NOT NULL,
  "creado_en"         timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "foto_recurso_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "foto_recurso_orden_ck" CHECK ("orden" BETWEEN 1 AND 10),
  CONSTRAINT "foto_recurso_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "catalogo"."recurso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "foto_recurso_archivo_id_key" ON "catalogo"."foto_recurso" ("archivo_id");
CREATE INDEX "foto_recurso_recurso_id_idx" ON "catalogo"."foto_recurso" ("recurso_id", "orden");

GRANT SELECT ON "catalogo"."categoria_recurso" TO sg_catalog_app;
GRANT SELECT, INSERT, UPDATE ON "catalogo"."recurso" TO sg_catalog_app;
GRANT SELECT, INSERT, UPDATE ON "catalogo"."espacio_detalle" TO sg_catalog_app;
-- Las características se reemplazan al corregir, y quitar una foto la borra.
GRANT SELECT, INSERT, DELETE ON "catalogo"."caracteristica_recurso" TO sg_catalog_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "catalogo"."foto_recurso" TO sg_catalog_app;
