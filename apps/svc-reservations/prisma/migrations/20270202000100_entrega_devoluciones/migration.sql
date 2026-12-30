-- R4 fase 9B (spec 005, FR-025): cuándo confirmó finanzas cada devolución. Lo que sale por Redis y no se confirma se pide
-- otra vez por la ruta interna. Solo agrega.
ALTER TABLE "reservas"."evento_outbox" ADD COLUMN "confirmado_en" timestamptz(6);
CREATE INDEX "evento_outbox_por_confirmar_idx" ON "reservas"."evento_outbox" ("id") WHERE "confirmado_en" IS NULL;
GRANT UPDATE ("confirmado_en") ON "reservas"."evento_outbox" TO sg_reservations_app;
