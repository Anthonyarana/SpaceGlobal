-- R4 6A (spec 005, FR-010, FR-013, FR-015): pago simulado. No se editan las migraciones anteriores.
-- "pago_desde" con valor = hay un pago del que aún no se sabe cómo quedó: no vence ni se suelta hasta saberlo.
ALTER TABLE "reservas"."reserva"
  ADD COLUMN "pago_intento_id"       uuid,
  ADD COLUMN "pago_desde"            timestamptz(6),
  -- El texto de las condiciones que la persona aceptó al pagar, y cuándo.
  ADD COLUMN "condiciones_aceptadas" varchar(2000),
  ADD COLUMN "aceptadas_en"          timestamptz(6),
  ADD CONSTRAINT "reserva_pago_ck" CHECK (
    "pago_desde" IS NULL OR ("estado" = 'HELD' AND "pago_intento_id" IS NOT NULL AND "aceptadas_en" IS NOT NULL)
  );

GRANT UPDATE ("pago_intento_id", "pago_desde", "condiciones_aceptadas", "aceptadas_en")
  ON "reservas"."reserva" TO sg_reservations_app;

-- Eventos para otros servicios, escritos en la misma transacción que el cambio. Se entregan en la fase 9.
CREATE TABLE "reservas"."evento_outbox" (
  "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
  "tipo"        varchar(40) NOT NULL,
  "version"     smallint NOT NULL,
  "reserva_id"  uuid NOT NULL,
  "datos"       jsonb NOT NULL,
  "ocurrido_en" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  "enviado_en"  timestamptz(6),
  CONSTRAINT "evento_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evento_outbox_reserva_id_fkey" FOREIGN KEY ("reserva_id")
    REFERENCES "reservas"."reserva" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- Una devolución por reserva: cada una tiene como máximo un cobro.
CREATE UNIQUE INDEX "evento_outbox_uno_por_reserva" ON "reservas"."evento_outbox" ("reserva_id", "tipo");
GRANT SELECT, INSERT, UPDATE ("enviado_en") ON "reservas"."evento_outbox" TO sg_reservations_app;

-- No se bloquea lo que se está pagando, aunque ya haya pasado su hora de vencer. Es la función de
-- `20270125000200_bloqueo_terminadas` con `r.pago_desde IS NOT NULL`.
CREATE OR REPLACE FUNCTION "reservas"."comprobar_bloqueo"(p_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  b reservas.bloqueo;
BEGIN
  SELECT * INTO b FROM reservas.bloqueo WHERE id = p_id AND anulado_en IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(b.recurso_id::text, 0));
  IF EXISTS (
    SELECT 1
      FROM reservas.reserva r
      JOIN reservas.asignacion_recurso a ON a.reserva_id = r.id AND a.activa
     WHERE r.recurso_id = b.recurso_id AND r.inicio < b.fin AND r.fin > b.inicio
       AND r.fin > clock_timestamp()
       AND (r.estado <> 'HELD' OR r.vence_en > clock_timestamp() OR r.pago_desde IS NOT NULL)
       AND (NOT EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id)
            OR EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id AND u.unidad_id = a.unidad_id))
  ) THEN
    RAISE EXCEPTION 'RESERVAS_CRUCE: ya hay una reserva' USING ERRCODE = '23P01';
  END IF;
END $$;
