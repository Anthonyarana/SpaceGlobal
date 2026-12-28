-- R3 T435 (spec 004, FR-006 y FR-010 a FR-012): horario semanal y bloqueos.
-- El horario son horas del reloj del lugar, sin zona; un bloqueo, instantes (UTC). Los tramos del horario se
-- reemplazan; un bloqueo no se borra ni cambia: se anula.
CREATE SCHEMA "reservas";

-- La versión del horario de cada recurso, para no pisar lo que guardó otra persona (también si quedó vacío).
CREATE TABLE "reservas"."horario" (
  -- Sin clave foránea: el recurso está en svc-catalog.
  "recurso_id"      uuid NOT NULL,
  "version"         integer NOT NULL,
  "actualizado_por" uuid NOT NULL,
  "actualizado_en"  timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "horario_pkey" PRIMARY KEY ("recurso_id"),
  CONSTRAINT "horario_version_ck" CHECK ("version" >= 0)
);

-- Día 1 es lunes; inicio y duración en minutos. Puede terminar al día siguiente.
CREATE TABLE "reservas"."horario_semanal" (
  "recurso_id" uuid NOT NULL,
  "dia"        smallint NOT NULL,
  "inicio"     smallint NOT NULL,
  "duracion"   smallint NOT NULL,
  CONSTRAINT "horario_semanal_pkey" PRIMARY KEY ("recurso_id", "dia", "inicio"),
  CONSTRAINT "horario_semanal_dia_ck" CHECK ("dia" BETWEEN 1 AND 7),
  CONSTRAINT "horario_semanal_inicio_ck" CHECK ("inicio" BETWEEN 0 AND 1410 AND "inicio" % 30 = 0),
  CONSTRAINT "horario_semanal_duracion_ck" CHECK ("duracion" BETWEEN 30 AND 1440 AND "duracion" % 30 = 0),
  CONSTRAINT "horario_semanal_recurso_id_fkey" FOREIGN KEY ("recurso_id")
    REFERENCES "reservas"."horario" ("recurso_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "reservas"."bloqueo" (
  "id"          uuid NOT NULL,
  "recurso_id"  uuid NOT NULL,
  "inicio"      timestamptz(6) NOT NULL,
  "fin"         timestamptz(6) NOT NULL,
  "tipo"        varchar(20) NOT NULL,
  "creado_por"  uuid NOT NULL,
  "creado_en"   timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "anulado_por" uuid,
  "anulado_en"  timestamptz(6),
  CONSTRAINT "bloqueo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bloqueo_periodo_ck" CHECK ("fin" > "inicio"),
  CONSTRAINT "bloqueo_tipo_ck" CHECK ("tipo" IN ('MAINTENANCE', 'INTERNAL_USE', 'OTHER')),
  CONSTRAINT "bloqueo_anulado_ck" CHECK (("anulado_en" IS NULL) = ("anulado_por" IS NULL))
);
CREATE INDEX "bloqueo_recurso_id_idx" ON "reservas"."bloqueo" ("recurso_id", "fin");

-- Sin filas, el bloqueo es de todo el recurso.
CREATE TABLE "reservas"."bloqueo_unidad" (
  "bloqueo_id" uuid NOT NULL,
  "unidad_id"  uuid NOT NULL,
  CONSTRAINT "bloqueo_unidad_pkey" PRIMARY KEY ("bloqueo_id", "unidad_id"),
  CONSTRAINT "bloqueo_unidad_bloqueo_id_fkey" FOREIGN KEY ("bloqueo_id")
    REFERENCES "reservas"."bloqueo" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

GRANT USAGE ON SCHEMA "reservas" TO sg_reservations_app;
GRANT SELECT, INSERT, UPDATE ON "reservas"."horario" TO sg_reservations_app;
GRANT SELECT, INSERT, DELETE ON "reservas"."horario_semanal" TO sg_reservations_app;
GRANT SELECT, INSERT ON "reservas"."bloqueo" TO sg_reservations_app;
GRANT UPDATE ("anulado_por", "anulado_en") ON "reservas"."bloqueo" TO sg_reservations_app;
GRANT SELECT, INSERT ON "reservas"."bloqueo_unidad" TO sg_reservations_app;
