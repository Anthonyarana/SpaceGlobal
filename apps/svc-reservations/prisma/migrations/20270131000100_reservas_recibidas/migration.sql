-- R4 fase 8 (FR-032): cuándo abrió por primera vez una reserva recibida quien administra el negocio que ofrece. Las
-- anteriores quedan sin valor: nadie las ha visto. La aplicación solo gana permiso para escribir esa columna.
ALTER TABLE "reservas"."reserva" ADD COLUMN "vista_en" timestamptz(6);
GRANT UPDATE ("vista_en") ON "reservas"."reserva" TO sg_reservations_app;

-- Para listar lo que le han reservado a un negocio, lo último primero.
CREATE INDEX "reserva_empresa_id_creada_en_id_idx" ON "reservas"."reserva" ("empresa_id", "creada_en", "id");
