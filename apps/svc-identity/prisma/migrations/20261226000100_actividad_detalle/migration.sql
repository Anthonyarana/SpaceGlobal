-- R2 T159: el registro de las consultas de datos personales necesita el servicio que pregunta y la cantidad de
-- personas (data-model.md, "registro_actividad: tipos nuevos"). Sin valores personales. No modifica filas previas.
ALTER TABLE "identidad"."registro_actividad"
  ADD COLUMN "detalle" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "identidad"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_detalle_ck" CHECK (jsonb_typeof("detalle") = 'object');
