// R2 T160: API interna de svc-identity (identity-api-r2.yaml, /internal/*). La usan los dos lados: identidad valida
// las peticiones y svc-organizations valida las respuestas.
import { z } from 'zod';
import { accessFields } from './access.js';

export const verifySessionSchema = z.strictObject({ sessionToken: z.string().max(64) });
export type VerifySession = z.infer<typeof verifySessionSchema>;

export const verifiedSessionSchema = z.strictObject({
  userId: z.uuid(),
  countryRequired: z.boolean(),
  expiresAt: z.iso.datetime({ offset: true }),
  ...accessFields,
});
export type VerifiedSession = z.infer<typeof verifiedSessionSchema>;

export const displayPurposeSchema = z.enum(['TEAM', 'INVITATION_PREVIEW', 'INVITATION_LIST', 'VERIFICATION_HISTORY']);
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
