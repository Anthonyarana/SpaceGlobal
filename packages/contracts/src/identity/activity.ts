// R2B fase 6 (spec 003, US5; FR-026 y FR-027): el historial de acciones internas. Cada servicio guarda y entrega el
// suyo. Las listas de acciones viven aquí para que una prueba de la web falle si alguna no tiene su texto.
import { z } from 'zod';
import { ROLE_LEVELS } from './roles.js';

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
  'DIRECCION_CONSULTADA',
  'PERMISO_RESERVAR',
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

/** Entrar, salir y mirar. Se guardan siempre (constitución, principio IX), pero no cambian nada. */
export const VIEW_ACTIONS: readonly string[] = [
  'ACCESO_CORRECTO',
  'SESION_CERRADA',
  'DATOS_PERSONALES_CONSULTADOS',
  'CLIENTE_BUSCADO',
  'HISTORIAL_CONSULTADO',
  'DOCUMENTO_CONSULTADO',
  'NEGOCIO_CONSULTADO',
  'NEGOCIOS_CONSULTADOS',
  'DIRECCION_CONSULTADA',
] satisfies readonly (IdentityAction | OrganizationAction)[];

export const ACTIVITY_PAGE_SIZE = 20;

/** Filtros: `from` incluido y `to` sin incluir. Van en la dirección: no son datos personales. */
export const activityQuerySchema = z.strictObject({
  person: z.uuid().optional(),
  /** El cargo que tenía la persona cuando lo hizo, o cualquiera de ese nivel. */
  role: z.string().max(20).regex(/^[A-Z][A-Z0-9_]*$/).optional(),
  level: z.enum(ROLE_LEVELS).optional(),
  /** Sin entrar, salir ni mirar. */
  onlyChanges: z.literal('true').optional(),
  action: z.string().max(40).regex(/^[A-Z][A-Z0-9_]*$/).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

/** El historial de negocios se filtra además por dónde está el negocio: país, después provincia y después ciudad. */
export const companyActivityQuerySchema = activityQuerySchema
  .extend({
    country: z.string().regex(/^[A-Z]{2}$/).optional(),
    division: z.string().regex(/^[A-Z0-9]{1,8}$/).optional(),
    city: z.string().regex(/^[A-Z0-9]{1,8}$/).optional(),
  })
  .refine((q) => (!q.division || q.country) && (!q.city || q.division), { error: 'incomplete_place' });
export type CompanyActivityQuery = z.infer<typeof companyActivityQuerySchema>;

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
  /** Dónde está el negocio ahora, en códigos. */
  place: z.strictObject({ country: z.string(), division: z.string(), city: z.string() }).nullable(),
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
  /** Los cargos del personal, para filtrar. */
  roles: z.array(z.strictObject({ code: z.string(), name: z.string(), level: z.enum(ROLE_LEVELS) })),
  /** Quienes tienen o tuvieron el cargo elegido. Vacío sin elegir uno: así la lista no crece con toda la empresa. */
  people: z.array(z.strictObject({ id: z.string(), name: z.string() })),
});
export type ActivityList = z.infer<typeof activityListSchema>;
