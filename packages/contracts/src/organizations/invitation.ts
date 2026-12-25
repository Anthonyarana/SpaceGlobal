// R2 T202: invitaciones a un negocio (FR-017, FR-040). Contrato: organizations-api.yaml.
import { z } from 'zod';
import { roleSchema } from './company.js';

/** 256 bits en base64url, sin relleno. Es un secreto: no se registra ni se pone en la dirección que ve el servidor. */
export const invitationTokenValueSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const invitationTokenSchema = z.strictObject({ token: invitationTokenValueSchema });
export type InvitationToken = z.infer<typeof invitationTokenSchema>;

export const invitationInputSchema = z.strictObject({ role: roleSchema });
export type InvitationInput = z.infer<typeof invitationInputSchema>;

export const createdInvitationSchema = z.object({
  id: z.uuid(),
  /** Se muestra una sola vez. El valor va en el fragmento. */
  link: z.string(),
  role: roleSchema,
  expiresAt: z.iso.datetime({ offset: true }),
});
export type CreatedInvitation = z.infer<typeof createdInvitationSchema>;

export const invitationStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED']);
export type InvitationStatus = z.infer<typeof invitationStatusSchema>;

export const invitationSchema = z.object({
  id: z.uuid(),
  role: roleSchema,
  status: invitationStatusSchema,
  createdByName: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  acceptedByName: z.string().optional(),
  resolvedAt: z.iso.datetime({ offset: true }).optional(),
});
export type Invitation = z.infer<typeof invitationSchema>;
export const invitationsSchema = z.array(invitationSchema);

/** Exactamente estos tres datos (FR-040). */
export const invitationPreviewSchema = z.strictObject({
  legalName: z.string(),
  role: roleSchema,
  invitedByName: z.string(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
