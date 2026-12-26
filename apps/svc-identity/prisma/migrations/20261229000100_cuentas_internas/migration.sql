-- R2B fase 3 (spec 003, US2): al generar un enlace nuevo para quien olvidó su contraseña, la anterior deja de servir
-- de inmediato. No se borra la credencial: se marca, y la activación la vuelve a dejar válida con la nueva.
ALTER TABLE "identidad"."credencial" ADD COLUMN "invalidada_en" TIMESTAMPTZ(6);
