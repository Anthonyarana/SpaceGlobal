-- R2B fase 5 (spec 003, FR-018 a FR-025): revisión y decisión.

-- RUC o tipo cambiados con el negocio suspendido: al reactivarlo vuelve a Pendiente (FR-023).
ALTER TABLE "proveedores"."expediente" ADD COLUMN "datos_cambiados" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "proveedores"."expediente"
  ADD CONSTRAINT "expediente_datos_cambiados_ck" CHECK (NOT "datos_cambiados" OR "estado" = 'SUSPENDIDA');

-- El motivo que escribió el personal va en la decisión; el historial la señala.
ALTER TABLE "proveedores"."verificacion" ADD COLUMN "decision_id" UUID;
ALTER TABLE "proveedores"."verificacion" ADD CONSTRAINT "verificacion_decision_id_fkey" FOREIGN KEY ("decision_id")
  REFERENCES "proveedores"."decision_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- FR-020: los estados solo cambian así, escriba quien escriba.
CREATE FUNCTION "proveedores"."expediente_transicion"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."estado" <> 'PENDIENTE' THEN
      RAISE EXCEPTION 'un expediente empieza pendiente' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."estado" = OLD."estado" THEN
    -- Seguir suspendido no olvida que hubo cambios.
    IF OLD."datos_cambiados" AND NOT NEW."datos_cambiados" THEN
      RAISE EXCEPTION 'la marca de datos cambiados solo se quita al reactivar' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD."estado" = 'PENDIENTE' AND NEW."estado" = 'EN_REVISION')
    OR (OLD."estado" = 'EN_REVISION' AND NEW."estado" IN ('CON_OBSERVACIONES', 'POR_DECIDIR'))
    OR (OLD."estado" = 'CON_OBSERVACIONES' AND NEW."estado" = 'EN_REVISION')
    OR (OLD."estado" = 'POR_DECIDIR' AND NEW."estado" IN ('VERIFICADA', 'RECHAZADA'))
    OR (OLD."estado" = 'RECHAZADA' AND NEW."estado" = 'EN_REVISION')
    OR (OLD."estado" = 'VERIFICADA' AND NEW."estado" = 'SUSPENDIDA')
    OR (OLD."estado" = 'SUSPENDIDA' AND NEW."estado" = 'VERIFICADA' AND NOT OLD."datos_cambiados")
    OR (OLD."estado" = 'SUSPENDIDA' AND NEW."estado" = 'PENDIENTE' AND OLD."datos_cambiados")
    OR (OLD."estado" <> 'SUSPENDIDA' AND NEW."estado" = 'PENDIENTE')
  ) THEN
    RAISE EXCEPTION 'cambio de estado no permitido: % a %', OLD."estado", NEW."estado" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "expediente_transicion" BEFORE INSERT OR UPDATE ON "proveedores"."expediente"
  FOR EACH ROW EXECUTE FUNCTION "proveedores"."expediente_transicion"();

-- Lo que hace el personal queda registrado (FR-018, FR-026).
ALTER TABLE "organizacion"."registro_actividad" DROP CONSTRAINT "registro_actividad_tipo_ck";
ALTER TABLE "organizacion"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_tipo_ck" CHECK ("tipo" IN (
    'EMPRESA_REGISTRADA', 'EMPRESA_CORREGIDA', 'RUC_CORREGIDO',
    'ESTABLECIMIENTO_REGISTRADO', 'ESTABLECIMIENTO_CORREGIDO', 'ESTABLECIMIENTO_DESACTIVADO', 'ESTABLECIMIENTO_REACTIVADO',
    'INVITACION_CREADA', 'INVITACION_CANCELADA', 'INVITACION_ACEPTADA', 'INVITACION_RECHAZADA',
    'ACCESO_RETIRADO', 'PAPEL_CAMBIADO', 'MIEMBRO_SALIO', 'VERIFICACION_CAMBIADA', 'LIMITE_ALCANZADO',
    'DOCUMENTO_CARGADO', 'DOCUMENTOS_ENVIADOS',
    'DOCUMENTO_CONSULTADO', 'DOCUMENTO_REVISADO', 'REVISION_TERMINADA', 'DECISION_TOMADA'
  ));
