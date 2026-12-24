// T066: esquemas de corrección de datos propios (FR-018 a FR-021, FR-026). Contrato: identity-api.yaml,
// components.schemas.UpdateMe, ChangeEmail, ChangePassword, Consent y Consents. Los usan svc-identity y la web.
import { z } from 'zod';
import {
  emailSchema,
  fullNameSchema,
  legalDocumentTypeSchema,
  localeSchema,
  newPasswordSchema,
  phoneSchema,
  timeZoneSchema,
} from './account.js';
import { loginPasswordSchema } from './session.js';

/** Códigos de problema (Problem.code) de las operaciones de /me. */
export const MeProblemCode = {
  /** Los datos cambiaron desde que se leyeron (otra ventana o dispositivo). */
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  /** La contraseña actual no coincide. Cuenta para el bloqueo (FR-015). */
  CURRENT_PASSWORD_INCORRECT: 'CURRENT_PASSWORD_INCORRECT',
  /** La cuenta está bloqueada por intentos fallidos; Retry-After indica cuánto falta. */
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  /** FR-031: se agotaron los 5 intentos de cambio de correo de la hora; Retry-After indica cuánto falta. */
  EMAIL_CHANGE_LIMIT_REACHED: 'EMAIL_CHANGE_LIMIT_REACHED',
} as const;

const EDITABLE_FIELDS = ['fullName', 'phone', 'locale', 'timeZone'] as const;

/**
 * FR-019: nombre, teléfono, idioma y zona horaria. El correo tiene su propia operación porque exige la contraseña.
 * `version` es la que se leyó: si los datos cambiaron desde entonces, el servidor responde 409 (edge case de dos
 * ventanas). Hace falta al menos un campo además de la versión (minProperties: 2).
 */
export const updateMeSchema = z
  .strictObject({
    fullName: fullNameSchema.optional(),
    phone: phoneSchema.optional(),
    locale: localeSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    version: z.int().min(1),
  })
  .refine((v) => EDITABLE_FIELDS.some((field) => v[field] !== undefined), { error: 'too_small' });
export type UpdateMe = z.infer<typeof updateMeSchema>;

/** FR-020: cambiar el correo exige la contraseña actual. */
export const changeEmailSchema = z.strictObject({
  newEmail: emailSchema,
  currentPassword: loginPasswordSchema,
});
export type ChangeEmail = z.infer<typeof changeEmailSchema>;

/** FR-020, FR-021: la nueva sigue la política (FR-003); la lista de comunes (FR-004) se revisa en el servidor. */
export const changePasswordSchema = z.strictObject({
  currentPassword: loginPasswordSchema,
  newPassword: newPasswordSchema,
});
export type ChangePassword = z.infer<typeof changePasswordSchema>;

export const consentActionSchema = z.enum(['ACCEPTED', 'INFORMED']);

/** FR-018, FR-026: qué texto, qué versión, qué se hizo y cuándo. */
export const consentSchema = z.strictObject({
  type: legalDocumentTypeSchema,
  action: consentActionSchema,
  documentId: z.uuid(),
  documentVersion: z.string(),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type Consent = z.infer<typeof consentSchema>;

export const consentsSchema = z.array(consentSchema);
