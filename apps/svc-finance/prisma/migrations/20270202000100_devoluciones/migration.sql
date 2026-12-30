-- R4 fase 9B (spec 005, FR-013, FR-025): devolución total simulada. La reserva es la clave: una sola por cobro, llegue el
-- aviso las veces que llegue. Solo se agrega.
CREATE TABLE "pagos"."devolucion" (
  "reserva_id" uuid NOT NULL,
  "motivo"     varchar(30) NOT NULL,
  "monto"      numeric(18,2) NOT NULL,
  "moneda"     char(3) NOT NULL,
  "creado_en"  timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "devolucion_pkey" PRIMARY KEY ("reserva_id"),
  CONSTRAINT "devolucion_motivo_ck" CHECK ("motivo" IN ('BUSINESS_UNAVAILABLE', 'NOT_CONFIRMABLE')),
  CONSTRAINT "devolucion_monto_ck" CHECK ("monto" >= 0 AND "moneda" = 'USD')
);
GRANT SELECT, INSERT ON "pagos"."devolucion" TO sg_finance_app;
