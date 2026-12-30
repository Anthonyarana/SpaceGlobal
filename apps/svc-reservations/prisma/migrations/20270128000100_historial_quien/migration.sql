-- R4 6B (spec 005, FR-030, RN-014): el historial dice además quién dio cada paso. No se editan las migraciones
-- anteriores. La aplicación sigue pudiendo solo leer e insertar: el historial no se edita ni se borra.
ALTER TABLE "reservas"."reserva_historial"
  ADD COLUMN "por" varchar(8) NOT NULL DEFAULT 'SYSTEM',
  ADD CONSTRAINT "reserva_historial_por_ck" CHECK ("por" IN ('PERSON', 'BUSINESS', 'SYSTEM'));

-- Lo ya anotado: guardar y pagar lo hizo la persona, y pasar a otra unidad, un cambio del negocio. Vencer queda como
-- automático.
UPDATE "reservas"."reserva_historial" SET "por" = 'PERSON' WHERE "estado" IN ('HELD', 'CONFIRMED');
UPDATE "reservas"."reserva_historial" SET "por" = 'BUSINESS' WHERE "estado" = 'REASSIGNED';
