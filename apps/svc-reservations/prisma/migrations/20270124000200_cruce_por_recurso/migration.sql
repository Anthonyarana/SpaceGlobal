-- R4 fase 4A, al revisar (FR-011): el cruce se mira dentro de cada recurso.
-- Los lugares de lo que no tiene código salen del id del recurso, que crea el navegador. Mirando solo la unidad, alguien
-- podría crear un recurso con un id casi igual al de otro negocio y, al reservar lo suyo, dejar ocupado lo ajeno.
ALTER TABLE "reservas"."asignacion_recurso" DROP CONSTRAINT "asignacion_recurso_sin_cruce";
ALTER TABLE "reservas"."asignacion_recurso" ADD CONSTRAINT "asignacion_recurso_sin_cruce"
  EXCLUDE USING gist ("recurso_id" WITH =, "unidad_id" WITH =, "periodo" WITH &&) WHERE ("activa");
