-- R4 T529 (spec 005, FR-010): cada persona tiene como máximo un horario guardado, y lo impide la base.
-- En la fase 4A una persona podía tener varios: antes de crear el índice se deja el más nuevo sin vencer de cada una y los
-- demás pasan a Vencida, con su historial. No se borra nada. Todo va en un solo bloque: o se hace entero o nada, y nadie
-- guarda entre un paso y el otro.
DO $$
BEGIN
  LOCK TABLE reservas.reserva IN SHARE ROW EXCLUSIVE MODE;

  WITH sobran AS (
    SELECT id FROM (
      SELECT id, vence_en,
             row_number() OVER (PARTITION BY usuario_id
                                ORDER BY (vence_en > clock_timestamp()) DESC, creada_en DESC, id DESC) AS puesto
        FROM reservas.reserva
       WHERE estado = 'HELD'
    ) guardados
     WHERE puesto > 1 OR vence_en <= clock_timestamp()
  ), vencidas AS (
    UPDATE reservas.reserva r
       SET estado = 'EXPIRED', vence_en = LEAST(r.vence_en, clock_timestamp())
      FROM sobran s
     WHERE r.id = s.id
    RETURNING r.id
  )
  INSERT INTO reservas.reserva_historial (reserva_id, estado) SELECT id, 'EXPIRED' FROM vencidas;

  CREATE UNIQUE INDEX "reserva_un_guardado" ON reservas.reserva ("usuario_id") WHERE "estado" = 'HELD';
  -- Para el límite por hora y para «Mis reservas».
  CREATE INDEX "reserva_usuario_id_creada_en_idx" ON reservas.reserva ("usuario_id", "creada_en");
  CREATE INDEX "reserva_usuario_id_inicio_id_idx" ON reservas.reserva ("usuario_id", "inicio", "id");
END $$;
