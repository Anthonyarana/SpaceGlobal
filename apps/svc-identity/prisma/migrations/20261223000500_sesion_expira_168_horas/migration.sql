-- La sesión vence 168 horas después de iniciarse (FR-011), sin depender de la zona horaria de la conexión.
-- INTERVAL '7 days' suma días de calendario en la zona de la sesión de PostgreSQL: si la semana cruza un
-- cambio de hora (p. ej. America/New_York), el vencimiento se desplaza una hora y la restricción fallaba.
-- Las sesiones existentes se crearon con +168 horas desde el servicio, así que siguen cumpliendo la regla.
-- Una sola sentencia: se quita y se agrega la restricción de forma atómica.
ALTER TABLE "identidad"."sesion"
  DROP CONSTRAINT "sesion_expira_en_ck",
  ADD CONSTRAINT "sesion_expira_en_ck" CHECK ("expira_en" = "creada_en" + INTERVAL '168 hours');
