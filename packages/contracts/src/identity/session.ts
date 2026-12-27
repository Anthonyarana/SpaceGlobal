// T053: esquema de acceso (FR-009, FR-010). Contrato: identity-api.yaml, components.schemas.Login y las
// operaciones createSession y deleteCurrentSession. Lo usan svc-identity y la pantalla /entrar.
import { z } from 'zod';
import { characterCount, emailSchema, PASSWORD_MAX_LENGTH } from './account.js';

/** Códigos de problema (Problem.code) del acceso. */
export const SessionProblemCode = {
  /** Único código de cualquier acceso fallido: correo inexistente, contraseña equivocada o cuenta no activa. */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /** Solo con la contraseña correcta de una cuenta de cliente bloqueada (spec 003, US6, escenario 4). */
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
} as const;

/**
 * La contraseña se recibe exactamente como se escribió: sin recortar ni normalizar. Aquí no se aplica la
 * política de contraseñas nuevas (12 caracteres, lista de comunes): solo se comprueba que no esté vacía ni supere
 * el máximo, así una regla nueva no impide entrar con una contraseña anterior a ella.
 */
export const loginPasswordSchema = z
  .string()
  .refine((v) => v.length > 0, { error: 'too_small' })
  .refine((v) => characterCount(v) <= PASSWORD_MAX_LENGTH, { error: 'too_big' });

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: loginPasswordSchema,
});
export type Login = z.infer<typeof loginSchema>;
