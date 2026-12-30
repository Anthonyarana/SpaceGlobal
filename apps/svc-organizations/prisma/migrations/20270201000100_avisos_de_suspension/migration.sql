-- R4 fase 9 (spec 005, FR-025; plan §5): avisos para otros servicios, escritos en la misma transacción que el cambio.
-- Solo ids. Solo se agrega.
CREATE TABLE "organizacion"."evento_outbox" (
  "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
  "tipo"        varchar(40) NOT NULL,
  "version"     smallint NOT NULL,
  "empresa_id"  uuid NOT NULL,
  "datos"       jsonb NOT NULL,
  "ocurrido_en" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  "enviado_en"  timestamptz(6),
  CONSTRAINT "evento_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evento_outbox_empresa_id_fkey" FOREIGN KEY ("empresa_id")
    REFERENCES "organizacion"."empresa" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "evento_outbox_tipo_ocurrido_en_id_idx" ON "organizacion"."evento_outbox" ("tipo", "ocurrido_en", "id");
CREATE INDEX "evento_outbox_por_enviar_idx" ON "organizacion"."evento_outbox" ("ocurrido_en") WHERE "enviado_en" IS NULL;
GRANT SELECT, INSERT, UPDATE ("enviado_en") ON "organizacion"."evento_outbox" TO sg_organizations_app;
