// R2 T160: API interna de svc-identity (identity-api-r2.yaml, /internal/*). La usan los dos lados: identidad valida
// las peticiones y svc-organizations valida las respuestas.
import { z } from 'zod';
import { accessFields } from './access.js';
import { ROLE_LEVELS } from './roles.js';

export const verifySessionSchema = z.strictObject({ sessionToken: z.string().max(64) });
export type VerifySession = z.infer<typeof verifySessionSchema>;

export const verifiedSessionSchema = z.strictObject({
  userId: z.uuid(),
  countryRequired: z.boolean(),
  /** Falta aceptar los términos o ver el aviso vigentes (spec 003, FR-041): solo puede leerlos, aceptarlos o salir. */
  legalPending: z.boolean(),
  expiresAt: z.iso.datetime({ offset: true }),
  ...accessFields,
});
export type VerifiedSession = z.infer<typeof verifiedSessionSchema>;

export const displayPurposeSchema = z.enum([
  'TEAM',
  'INVITATION_PREVIEW',
  'INVITATION_LIST',
  'VERIFICATION_HISTORY',
  'STAFF_ACTIVITY',
  'INVENTORY_HISTORY',
  'COMPANY_BOOKINGS',
  'RESERVATION_RECEIVED',
]);
export type DisplayPurpose = z.infer<typeof displayPurposeSchema>;

export const displayUsersSchema = z.strictObject({
  requesterUserId: z.uuid().optional(),
  purpose: displayPurposeSchema,
  /** El teléfono no se puede pedir (FR-039). */
  fields: z
    .array(z.enum(['name', 'email']))
    .min(1)
    .refine((v) => new Set(v).size === v.length, { error: 'duplicated' }),
  userIds: z.array(z.uuid()).min(1).max(200),
});
export type DisplayUsers = z.infer<typeof displayUsersSchema>;

export const displayedUsersSchema = z.array(
  z.strictObject({ userId: z.uuid(), name: z.string().optional(), email: z.string().optional() }),
);
export type DisplayedUser = z.infer<typeof displayedUsersSchema>[number];

/** Los cargos del personal y quién los tuvo, con sus fechas. Solo identificadores: ningún dato personal. */
export const staffRolesSchema = z.array(
  z.strictObject({
    code: z.string(),
    name: z.string(),
    level: z.enum(ROLE_LEVELS),
    terms: z.array(
      z.strictObject({
        userId: z.uuid(),
        from: z.iso.datetime({ offset: true }),
        until: z.iso.datetime({ offset: true }).nullable(),
      }),
    ),
  }),
);
export type StaffRole = z.infer<typeof staffRolesSchema>[number];

/** Quiénes tuvieron el cargo o el nivel pedido, y cuándo. `null` si no se pidió ninguno. */
export function staffTerms(roles: readonly StaffRole[], by: { role?: string | undefined; level?: string | undefined }) {
  if (!by.role && !by.level) return null;
  return roles
    .filter((r) => (!by.role || r.code === by.role) && (!by.level || r.level === by.level))
    .flatMap((r) => r.terms);
}

/** R2B fase 4: antes de la primera carga de documentos hay que haber visto el aviso vigente (spec 003, FR-019). */
export const privacyNoticeQuerySchema = z.strictObject({ userId: z.uuid() });
export type PrivacyNoticeQuery = z.infer<typeof privacyNoticeQuerySchema>;
export const privacyNoticeStatusSchema = z.strictObject({ shown: z.boolean() });
export type PrivacyNoticeStatus = z.infer<typeof privacyNoticeStatusSchema>;

/** POST /me/privacy-notice: la persona vio el aviso vigente. */
export const acknowledgePrivacySchema = z.strictObject({ privacyDocumentId: z.uuid() });
export type AcknowledgePrivacy = z.infer<typeof acknowledgePrivacySchema>;
