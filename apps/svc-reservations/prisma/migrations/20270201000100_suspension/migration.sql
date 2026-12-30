-- R4 fase 9 (spec 005, FR-025; plan §5): los avisos de suspensión ya aplicados. Uno repetido no hace nada, y mientras se
-- paga sirve para no confirmar lo guardado antes de la suspensión. Solo se agrega.
CREATE TABLE "reservas"."evento_procesado" (
  "evento_id"    uuid NOT NULL,
  "tipo"         varchar(40) NOT NULL,
  "empresa_id"   uuid NOT NULL,
  "ocurrido_en"  timestamptz(6) NOT NULL,
  "procesado_en" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "evento_procesado_pkey" PRIMARY KEY ("evento_id")
);
CREATE INDEX "evento_procesado_empresa_id_ocurrido_en_idx" ON "reservas"."evento_procesado" ("empresa_id", "ocurrido_en");
GRANT SELECT, INSERT ON "reservas"."evento_procesado" TO sg_reservations_app;
