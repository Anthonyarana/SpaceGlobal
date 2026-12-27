// R2B fase 6 (spec 003, US5; FR-026 y FR-027): el historial de acciones internas. Cada servicio guarda y entrega el
// suyo. Las listas de acciones viven aquí para que una prueba de la web falle si alguna no tiene su texto.
import { z } from 'zod';

export const IDENTITY_ACTIONS = [
  'CUENTA_CREADA',
  'ACCESO_CORRECTO',
  'ACCESO_FALLIDO',
  'CUENTA_BLOQUEADA',
  'SESION_CERRADA',
  'SESIONES_REVOCADAS',
  'DATOS_CORREGIDOS',
  'CORREO_CAMBIADO',
  'CONTRASENA_CAMBIADA',
  'CONSENTIMIENTO_REGISTRADO',
  'ORIGEN_LIMITADO',
  'UBICACION_ACTUALIZADA',
  'DATOS_PERSONALES_CONSULTADOS',
  'CUENTA_INTERNA_CREADA',
  'ENLACE_DE_ACTIVACION_GENERADO',
  'CUENTA_ACTIVADA',
  'ROL_ASIGNADO',
  'ROL_RETIRADO',
  'CUENTA_DESACTIVADA',
  'CUENTA_REACTIVADA',
  'ROL_CREADO',
  'ROL_CAMBIADO',
  'ROL_DESACTIVADO',
  'ROL_REACTIVADO',
  'TEXTO_LEGAL_PUBLICADO',
  'CLIENTE_BUSCADO',
  'CLIENTE_BLOQUEADO',
  'CLIENTE_DESBLOQUEADO',
  'HISTORIAL_CONSULTADO',
] as const;
export type IdentityAction = (typeof IDENTITY_ACTIONS)[number];

export const ORGANIZATION_ACTIONS = [
  'EMPRESA_REGISTRADA',
  'EMPRESA_CORREGIDA',
  'RUC_CORREGIDO',
  'ESTABLECIMIENTO_REGISTRADO',
  'ESTABLECIMIENTO_CORREGIDO',
  'ESTABLECIMIENTO_DESACTIVADO',
  'ESTABLECIMIENTO_REACTIVADO',
  'INVITACION_CREADA',
  'INVITACION_CANCELADA',
  'INVITACION_ACEPTADA',
  'INVITACION_RECHAZADA',
  'ACCESO_RETIRADO',
  'PAPEL_CAMBIADO',
  'MIEMBRO_SALIO',
  'VERIFICACION_CAMBIADA',
  'LIMITE_ALCANZADO',
  'DOCUMENTO_CARGADO',
  'DOCUMENTOS_ENVIADOS',
  'DOCUMENTO_CONSULTADO',
  'DOCUMENTO_REVISADO',
  'REVISION_TERMINADA',
  'DECISION_TOMADA',
  'NEGOCIO_CONSULTADO',
  'NEGOCIOS_CONSULTADOS',
  'HISTORIAL_CONSULTADO',
] as const;
export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

/** Las del personal en svc-organizations: las demás las hacen los negocios y no son de este historial. */
export const STAFF_ORGANIZATION_ACTIONS = [
  'DOCUMENTO_CONSULTADO',
  'DOCUMENTO_REVISADO',
  'REVISION_TERMINADA',
  'DECISION_TOMADA',
  'NEGOCIO_CONSULTADO',
  'NEGOCIOS_CONSULTADOS',
  'HISTORIAL_CONSULTADO',
] as const satisfies readonly OrganizationAction[];

export const ACTIVITY_PAGE_SIZE = 20;

/** Filtros por persona, acción y fechas: `from` incluido y `to` sin incluir. Van en la dirección: no son datos personales. */
export const activityQuerySchema = z.strictObject({
  person: z.uuid().optional(),
  action: z.string().max(40).regex(/^[A-Z][A-Z0-9_]*$/).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

export const activityEntrySchema = z.strictObject({
  id: z.string(),
  occurredAt: z.string(),
  /** Nulo: se hizo con el comando del servidor. */
  person: z.string().nullable(),
  action: z.string(),
  /** Un código; la pantalla lo traduce. Nunca el texto de un motivo cifrado. */
  reason: z.string().nullable(),
  /** La cuenta o el negocio afectado. Nunca un correo. */
  subject: z.string().nullable(),
  /** El rol del que se trata. */
  role: z.string().nullable(),
  /** Permisos agregados y quitados a un rol (FR-037). */
  added: z.array(z.string()),
  removed: z.array(z.string()),
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const activityListSchema = z.strictObject({
  items: z.array(activityEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  /** Para filtrar por persona. */
  people: z.array(z.strictObject({ id: z.string(), name: z.string() })),
});
export type ActivityList = z.infer<typeof activityListSchema>;
