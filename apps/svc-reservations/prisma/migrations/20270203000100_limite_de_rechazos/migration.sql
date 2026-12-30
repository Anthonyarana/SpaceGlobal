-- R4 fase 10 (FR-013): cuántos pagos rechazados lleva lo guardado. Con 10 no admite más. Solo agrega.
ALTER TABLE "reservas"."reserva" ADD COLUMN "pagos_rechazados" SMALLINT NOT NULL DEFAULT 0;
GRANT UPDATE ("pagos_rechazados") ON "reservas"."reserva" TO sg_reservations_app;
