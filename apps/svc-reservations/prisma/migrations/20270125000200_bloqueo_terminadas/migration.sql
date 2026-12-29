-- R4 fase 4B, al revisar (FR-024): una reserva que ya terminó no impide bloquear. Es la función de
-- `20270124000100_reservas` con una condición más: `r.fin > clock_timestamp()`.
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
       AND (r.estado <> 'HELD' OR r.vence_en > clock_timestamp())
       AND (NOT EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id)
            OR EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id AND u.unidad_id = a.unidad_id))
  ) THEN
    RAISE EXCEPTION 'RESERVAS_CRUCE: ya hay una reserva' USING ERRCODE = '23P01';
  END IF;
END $$;
