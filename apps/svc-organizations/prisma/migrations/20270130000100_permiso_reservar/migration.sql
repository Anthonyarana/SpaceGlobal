-- R4 fase 7 (spec 005, FR-020): quien administra autoriza a un miembro a reservar a nombre del negocio. Por defecto no.
-- Quien administra puede por su papel, así que la columna solo cuenta para los miembros.
ALTER TABLE "organizacion"."miembro" ADD COLUMN "puede_reservar" BOOLEAN NOT NULL DEFAULT false;

-- Cada cambio del permiso queda en el registro de actividad.
ALTER TABLE "organizacion"."registro_actividad" DROP CONSTRAINT "registro_actividad_tipo_ck";
ALTER TABLE "organizacion"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_tipo_ck" CHECK ("tipo" IN (
    'EMPRESA_REGISTRADA', 'EMPRESA_CORREGIDA', 'RUC_CORREGIDO',
    'ESTABLECIMIENTO_REGISTRADO', 'ESTABLECIMIENTO_CORREGIDO', 'ESTABLECIMIENTO_DESACTIVADO', 'ESTABLECIMIENTO_REACTIVADO',
    'INVITACION_CREADA', 'INVITACION_CANCELADA', 'INVITACION_ACEPTADA', 'INVITACION_RECHAZADA',
    'ACCESO_RETIRADO', 'PAPEL_CAMBIADO', 'MIEMBRO_SALIO', 'VERIFICACION_CAMBIADA', 'LIMITE_ALCANZADO',
    'DOCUMENTO_CARGADO', 'DOCUMENTOS_ENVIADOS',
    'DOCUMENTO_CONSULTADO', 'DOCUMENTO_REVISADO', 'REVISION_TERMINADA', 'DECISION_TOMADA',
    'NEGOCIO_CONSULTADO', 'NEGOCIOS_CONSULTADOS', 'HISTORIAL_CONSULTADO', 'DIRECCION_CONSULTADA', 'PERMISO_RESERVAR'
  ));
