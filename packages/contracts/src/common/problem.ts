import { z } from 'zod';

/** Error de validación de un campo. Nunca lleva el valor recibido. */
export const fieldErrorSchema = z.strictObject({
  field: z.string(),
  code: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

/**
 * Formato de error RFC 9457 (`application/problem+json`), según `components.schemas.Problem`
 * de `specs/001-user-accounts/contracts/identity-api.yaml`. Nunca incluye datos personales.
 */
export const problemSchema = z.strictObject({
  type: z.string(),
  title: z.string(),
  status: z.int(),
  code: z.string(),
  correlationId: z.uuid(),
  errors: z.array(fieldErrorSchema).optional(),
  /** R3: en un 409 del catálogo, los datos actuales. */
  current: z.unknown().optional(),
});
export type Problem = z.infer<typeof problemSchema>;

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';
