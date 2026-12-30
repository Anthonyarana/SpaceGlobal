-- R4 fase 7 (FR-031): quien administra ve las reservas hechas a nombre de su negocio. La columna
-- `empresa_solicitante_id` existe desde la fase 4A; falta el índice para listarlas.
CREATE INDEX "reserva_empresa_solicitante_id_inicio_id_idx"
  ON "reservas"."reserva" ("empresa_solicitante_id", "inicio", "id") WHERE "empresa_solicitante_id" IS NOT NULL;
