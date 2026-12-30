-- R4 T541 (spec 005, FR-013, SC-002): cobro simulado. Una fila por intento; el cierre de una reserva es otra fila.
CREATE SCHEMA IF NOT EXISTS "pagos";
GRANT USAGE ON SCHEMA "pagos" TO sg_finance_app;

CREATE TABLE "pagos"."pago" (
  -- Sin clave foránea: la reserva está en svc-reservations.
  "reserva_id"   uuid NOT NULL,
  "intento_id"   uuid NOT NULL,
  "estado"       varchar(10) NOT NULL,
  "monto"        numeric(18,2),
  "moneda"       char(3),
  "pais"         char(2),
  "zona_horaria" varchar(64),
  "creado_en"    timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "pago_pkey" PRIMARY KEY ("reserva_id", "intento_id"),
  CONSTRAINT "pago_estado_ck" CHECK ("estado" IN ('APPROVED', 'REJECTED', 'CLOSED')),
  -- Un cobro siempre dice cuánto; un cierre no cobra nada.
  CONSTRAINT "pago_monto_ck" CHECK (
    ("estado" = 'CLOSED' AND "monto" IS NULL AND "moneda" IS NULL)
    OR ("estado" <> 'CLOSED' AND "monto" IS NOT NULL AND "monto" >= 0 AND "moneda" IS NOT NULL AND "moneda" = 'USD'
        AND "pais" IS NOT NULL AND "zona_horaria" IS NOT NULL)
  )
);
-- Un solo cobro aprobado por reserva y, si se cerró antes de cobrar, ninguno: lo impide la base aunque lleguen a la vez.
CREATE UNIQUE INDEX "pago_uno_por_reserva" ON "pagos"."pago" ("reserva_id") WHERE "estado" <> 'REJECTED';

-- Un cobro no se cambia ni se borra.
GRANT SELECT, INSERT ON "pagos"."pago" TO sg_finance_app;
