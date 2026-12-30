-- R4 fase 5 (FR-024, plan §3): con qué permiso está vedado cada ámbito, para que terminar un cambio se pueda repetir y no
-- quite la veda de otro. No se edita la migración de reservas: se añade.
ALTER TABLE "reservas"."control" ADD COLUMN "cambio_id" uuid;
CREATE UNIQUE INDEX "control_cambio_id_key" ON "reservas"."control" ("cambio_id");
