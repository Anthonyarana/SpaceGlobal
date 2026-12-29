-- R4 T522 (spec 005, FR-010, FR-011, FR-014, FR-016): reservas y horarios guardados.
-- El cruce lo impide la base: la asignación no deja dos periodos activos sobre la misma unidad, y los disparadores no dejan
-- bloquear lo reservado ni reservar lo bloqueado, con el mismo turno por recurso que usa el servicio.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA "reservas";

-- Lo que se guarda queda congelado: el servicio solo puede cambiar el estado y el vencimiento.
CREATE TABLE "reservas"."reserva" (
  -- Lo crea el navegador: repetir un envío no crea otra.
  "id"                     uuid NOT NULL,
  -- Sin claves foráneas: recurso y oferta están en svc-catalog; negocio, establecimiento y personas, en otros servicios.
  "recurso_id"             uuid NOT NULL,
  "oferta_id"              uuid NOT NULL,
  "empresa_id"             uuid NOT NULL,
  "establecimiento_id"     uuid NOT NULL,
  "usuario_id"             uuid NOT NULL,
  "empresa_solicitante_id" uuid,
  "estado"                 varchar(10) NOT NULL,
  "titulo"                 varchar(120) NOT NULL,
  "inicio"                 timestamptz(6) NOT NULL,
  "fin"                    timestamptz(6) NOT NULL,
  "cantidad"               integer NOT NULL,
  "precio_hora"            numeric(10,2) NOT NULL,
  "descuento"              jsonb,
  "total"                  numeric(18,2) NOT NULL,
  "desglose"               jsonb NOT NULL,
  "moneda"                 char(3) NOT NULL,
  "comision_porcentaje"    numeric(5,2) NOT NULL DEFAULT 10,
  "cancelacion"            varchar(10) NOT NULL,
  "condiciones"            varchar(2000),
  "tiempo_libre_minutos"   smallint NOT NULL,
  "pais"                   char(2) NOT NULL,
  "zona_horaria"           varchar(64) NOT NULL,
  "vence_en"               timestamptz(6),
  "creada_en"              timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reserva_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reserva_estado_ck" CHECK ("estado" IN ('HELD', 'EXPIRED', 'CONFIRMED', 'COMPLETED', 'ANNULLED')),
  CONSTRAINT "reserva_periodo_ck" CHECK ("fin" > "inicio"),
  CONSTRAINT "reserva_cantidad_ck" CHECK ("cantidad" >= 1),
  CONSTRAINT "reserva_total_ck" CHECK ("total" >= 0 AND "precio_hora" >= 0),
  CONSTRAINT "reserva_moneda_ck" CHECK ("moneda" = 'USD'),
  CONSTRAINT "reserva_comision_ck" CHECK ("comision_porcentaje" BETWEEN 0 AND 100),
  CONSTRAINT "reserva_cancelacion_ck" CHECK ("cancelacion" IN ('FLEXIBLE', 'MODERATE', 'STRICT')),
  CONSTRAINT "reserva_tiempo_libre_ck" CHECK ("tiempo_libre_minutos" IN (0, 30, 60, 90, 120)),
  CONSTRAINT "reserva_vence_ck" CHECK ("estado" <> 'HELD' OR "vence_en" IS NOT NULL)
);
CREATE INDEX "reserva_recurso_id_fin_idx" ON "reservas"."reserva" ("recurso_id", "fin");
CREATE INDEX "reserva_estado_vence_en_idx" ON "reservas"."reserva" ("estado", "vence_en");

CREATE TABLE "reservas"."reserva_historial" (
  "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
  "reserva_id" uuid NOT NULL,
  "estado"     varchar(10) NOT NULL,
  "en"         timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "reserva_historial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reserva_historial_reserva_id_fkey" FOREIGN KEY ("reserva_id")
    REFERENCES "reservas"."reserva" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "reserva_historial_reserva_id_idx" ON "reservas"."reserva_historial" ("reserva_id");

-- Un cambio en curso o reciente de un recurso, un establecimiento o un negocio: quien guarda lo comprueba antes de confirmar.
CREATE TABLE "reservas"."control" (
  "ambito_id"   uuid NOT NULL,
  "version"     integer NOT NULL,
  "vedado_hasta" timestamptz(6),
  "cambiado_en" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "control_pkey" PRIMARY KEY ("ambito_id")
);

-- Una fila por unidad. En lo que no tiene código, cada lugar tiene su id fijo. El periodo incluye el tiempo libre.
CREATE TABLE "reservas"."asignacion_recurso" (
  "reserva_id" uuid NOT NULL,
  "recurso_id" uuid NOT NULL,
  "unidad_id"  uuid NOT NULL,
  "periodo"    tstzrange NOT NULL,
  "activa"     boolean NOT NULL DEFAULT true,
  CONSTRAINT "asignacion_recurso_pkey" PRIMARY KEY ("reserva_id", "unidad_id"),
  CONSTRAINT "asignacion_recurso_reserva_id_fkey" FOREIGN KEY ("reserva_id")
    REFERENCES "reservas"."reserva" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "asignacion_recurso_sin_cruce" EXCLUDE USING gist ("unidad_id" WITH =, "periodo" WITH &&) WHERE ("activa")
);

-- Vencida o anulada, deja de apartar.
CREATE FUNCTION "reservas"."liberar_asignacion"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE reservas.asignacion_recurso SET activa = false WHERE reserva_id = NEW.id AND activa;
  RETURN NULL;
END $$;
CREATE TRIGGER "reserva_libera" AFTER UPDATE OF "estado" ON "reservas"."reserva"
  FOR EACH ROW WHEN (NEW.estado IN ('EXPIRED', 'ANNULLED')) EXECUTE FUNCTION "reservas"."liberar_asignacion"();

-- No se reserva lo bloqueado. El tiempo libre no cuenta contra bloqueos: se compara lo reservado.
CREATE FUNCTION "reservas"."asignacion_sin_bloqueo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.recurso_id::text, 0));
  IF EXISTS (
    SELECT 1
      FROM reservas.reserva r
      JOIN reservas.bloqueo b ON b.recurso_id = NEW.recurso_id AND b.anulado_en IS NULL AND b.inicio < r.fin AND b.fin > r.inicio
     WHERE r.id = NEW.reserva_id
       AND (NOT EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id)
            OR EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id AND u.unidad_id = NEW.unidad_id))
  ) THEN
    RAISE EXCEPTION 'RESERVAS_CRUCE: lo pedido está bloqueado' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "asignacion_sin_bloqueo" BEFORE INSERT OR UPDATE ON "reservas"."asignacion_recurso"
  FOR EACH ROW WHEN (NEW.activa) EXECUTE FUNCTION "reservas"."asignacion_sin_bloqueo"();

-- No se bloquea lo reservado. Lo guardado que ya venció no cuenta.
CREATE FUNCTION "reservas"."comprobar_bloqueo"(p_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  b reservas.bloqueo;
BEGIN
  SELECT * INTO b FROM reservas.bloqueo WHERE id = p_id AND anulado_en IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(b.recurso_id::text, 0));
  IF EXISTS (
    SELECT 1
      FROM reservas.reserva r
      JOIN reservas.asignacion_recurso a ON a.reserva_id = r.id AND a.activa
     WHERE r.recurso_id = b.recurso_id AND r.inicio < b.fin AND r.fin > b.inicio
       AND (r.estado <> 'HELD' OR r.vence_en > clock_timestamp())
       AND (NOT EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id)
            OR EXISTS (SELECT 1 FROM reservas.bloqueo_unidad u WHERE u.bloqueo_id = b.id AND u.unidad_id = a.unidad_id))
  ) THEN
    RAISE EXCEPTION 'RESERVAS_CRUCE: ya hay una reserva' USING ERRCODE = '23P01';
  END IF;
END $$;

CREATE FUNCTION "reservas"."bloqueo_sin_reserva"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM reservas.comprobar_bloqueo(NEW.id);
  RETURN NULL;
END $$;
CREATE FUNCTION "reservas"."bloqueo_unidad_sin_reserva"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM reservas.comprobar_bloqueo(NEW.bloqueo_id);
  RETURN NULL;
END $$;
-- Al final de la transacción: un bloqueo de unas unidades se guarda en dos pasos.
CREATE CONSTRAINT TRIGGER "bloqueo_sin_reserva" AFTER INSERT OR UPDATE ON "reservas"."bloqueo"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "reservas"."bloqueo_sin_reserva"();
CREATE CONSTRAINT TRIGGER "bloqueo_unidad_sin_reserva" AFTER INSERT OR UPDATE ON "reservas"."bloqueo_unidad"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "reservas"."bloqueo_unidad_sin_reserva"();

GRANT SELECT, INSERT, UPDATE ("estado", "vence_en") ON "reservas"."reserva" TO sg_reservations_app;
GRANT SELECT, INSERT ON "reservas"."reserva_historial" TO sg_reservations_app;
GRANT SELECT, INSERT, UPDATE ("activa") ON "reservas"."asignacion_recurso" TO sg_reservations_app;
GRANT SELECT, INSERT, UPDATE ON "reservas"."control" TO sg_reservations_app;
