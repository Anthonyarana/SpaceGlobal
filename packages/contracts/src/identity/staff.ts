// R2B fase 2 (spec 003, FR-005, FR-007 y FR-009): activación de una cuenta interna y entrada al panel.
import { z } from 'zod';
import { permissionSchema } from './access.js';
import { emailSchema, fullNameSchema, newPasswordSchema } from './account.js';

/** El valor del enlace. Si no tiene la forma correcta, el servidor responde como con un enlace que no existe. */
const activationTokenSchema = z.string().max(64);

export const checkActivationSchema = z.strictObject({ token: activationTokenSchema });
export type CheckActivation = z.infer<typeof checkActivationSchema>;

export const activateAccountSchema = z.strictObject({ token: activationTokenSchema, password: newPasswordSchema });
export type ActivateAccount = z.infer<typeof activateAccountSchema>;

/** Lo único que muestra un enlace vigente: qué cuenta se activa. */
export const activationPreviewSchema = z.strictObject({ fullName: z.string(), email: z.string() });
export type ActivationPreview = z.infer<typeof activationPreviewSchema>;

export const panelSchema = z.strictObject({
  roles: z.array(z.strictObject({ code: z.string(), name: z.string() })),
  permissions: z.array(permissionSchema),
  /** Cuentas internas que pueden entrar. Solo para quien administra cuentas (FR-038). */
  activeAccounts: z.number().int().nullable(),
});
export type Panel = z.infer<typeof panelSchema>;

// R2B fase 3 (FR-008 a FR-014 y FR-031): cuentas internas.

/** Código de un rol interno. Cuáles existen lo dice la base (GET /roles): el servidor rechaza los que no. */
export const staffRoleSchema = z
  .string()
  .max(20)
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .refine((code) => code !== 'CLIENTE');

/** Motivos para desactivar: una lista, para no escribir datos personales en el historial (FR-031). */
export const DEACTIVATION_REASONS = [
  'YA_NO_TRABAJA_AQUI',
  'CAMBIO_DE_FUNCIONES',
  'SOSPECHA_DE_USO_INDEBIDO',
  'CUENTA_CREADA_POR_ERROR',
] as const;
export const deactivationReasonSchema = z.enum(DEACTIVATION_REASONS);
export type DeactivationReason = z.infer<typeof deactivationReasonSchema>;

const rolesSchema = z
  .array(staffRoleSchema)
  .min(1)
  .max(50)
  .refine((roles) => new Set(roles).size === roles.length);

export const createStaffSchema = z.strictObject({ fullName: fullNameSchema, email: emailSchema, roles: rolesSchema });
export type CreateStaff = z.infer<typeof createStaffSchema>;

export const setStaffRolesSchema = z.strictObject({ roles: rolesSchema });
export type SetStaffRoles = z.infer<typeof setStaffRolesSchema>;

export const deactivateStaffSchema = z.strictObject({ reason: deactivationReasonSchema });
export type DeactivateStaff = z.infer<typeof deactivateStaffSchema>;

/** `PENDING`: no puede entrar hasta abrir su enlace y elegir la contraseña. */
export const staffStatusSchema = z.enum(['ACTIVE', 'PENDING', 'DEACTIVATED']);
export type StaffStatus = z.infer<typeof staffStatusSchema>;

export const staffAccountSchema = z.strictObject({
  id: z.string(),
  fullName: z.string(),
  email: z.string(),
  status: staffStatusSchema,
  roles: z.array(z.string()),
  lastAccessAt: z.string().nullable(),
  /** La cuenta de quien pregunta: no puede cambiarse a sí misma (FR-011). */
  self: z.boolean(),
});
export type StaffAccount = z.infer<typeof staffAccountSchema>;

export const staffListSchema = z.strictObject({ accounts: z.array(staffAccountSchema) });
export type StaffList = z.infer<typeof staffListSchema>;

/** El enlace de activación: se entrega una sola vez y no se puede volver a consultar (FR-009). */
export const activationLinkSchema = z.strictObject({ link: z.string(), expiresAt: z.string() });
export type ActivationLink = z.infer<typeof activationLinkSchema>;

export const StaffProblemCode = {
  OWN_ACCOUNT: 'OWN_ACCOUNT',
  ACCOUNT_DEACTIVATED: 'ACCOUNT_DEACTIVATED',
  ROLE_UNAVAILABLE: 'ROLE_UNAVAILABLE',
} as const;
