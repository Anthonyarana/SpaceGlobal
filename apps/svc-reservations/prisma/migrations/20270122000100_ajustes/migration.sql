-- R4 T510 (spec 005, FR-022 y FR-023): anticipación y tiempo libre, uno por negocio. Sin fila, 24 horas y nada.
CREATE TABLE "reservas"."ajuste_negocio" (
  -- Sin clave foránea: el negocio está en svc-organizations.
  "empresa_id"           uuid NOT NULL,
  "anticipacion_horas"   smallint NOT NULL,
  "tiempo_libre_minutos" smallint NOT NULL,
  "version"              integer NOT NULL,
  "actualizado_por"      uuid NOT NULL,
  "actualizado_en"       timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ajuste_negocio_pkey" PRIMARY KEY ("empresa_id"),
  CONSTRAINT "ajuste_negocio_anticipacion_ck" CHECK ("anticipacion_horas" BETWEEN 2 AND 168),
  CONSTRAINT "ajuste_negocio_tiempo_libre_ck" CHECK ("tiempo_libre_minutos" IN (0, 30, 60, 90, 120)),
  CONSTRAINT "ajuste_negocio_version_ck" CHECK ("version" >= 1)
);

GRANT SELECT, INSERT, UPDATE ON "reservas"."ajuste_negocio" TO sg_reservations_app;
