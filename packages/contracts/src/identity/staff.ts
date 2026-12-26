// R2B fase 2 (spec 003, FR-005, FR-007 y FR-009): activación de una cuenta interna y entrada al panel.
import { z } from 'zod';
import { permissionSchema } from './access.js';
import { newPasswordSchema } from './account.js';

/** El valor del enlace. Si no tiene la forma correcta, el servidor responde como con un enlace que no existe. */
const activationTokenSchema = z.string().max(64);

export const checkActivationSchema = z.strictObject({ token: activationTokenSchema });
export type CheckActivation = z.infer<typeof checkActivationSchema>;

export const activateAccountSchema = z.strictObject({ token: activationTokenSchema, password: newPasswordSchema });
export type ActivateAccount = z.infer<typeof activateAccountSchema>;

/** Lo único que muestra un enlace vigente: qué cuenta se activa. */
export const activationPreviewSchema = z.strictObject({ fullName: z.string(), email: z.string() });
export type ActivationPreview = z.infer<typeof activationPreviewSchema>;

export const panelSchema = z.strictObject({ roles: z.array(z.string()), permissions: z.array(permissionSchema) });
export type Panel = z.infer<typeof panelSchema>;
