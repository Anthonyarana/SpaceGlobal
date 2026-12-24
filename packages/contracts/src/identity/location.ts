// R2 T145: ubicación de la persona (FR-001 a FR-008). Contrato: PersonLocation en identity-api.yaml.
// El esquema comprueba la forma; que los códigos existan en el catálogo lo comprueba el servidor con
// @spaceglobal/geo (T146).
import { z } from 'zod';

export const personLocationSchema = z
  .strictObject({
    country: z.string().regex(/^[A-Z]{2}$/),
    division: z.string().min(1).max(8).nullable().optional(),
    city: z.string().min(1).max(8).nullable().optional(),
  })
  // Ciudad solo con división (FR-005).
  .refine((v) => !v.city || Boolean(v.division), { error: 'CITY_WITHOUT_DIVISION', path: ['city'] });
export type PersonLocation = z.infer<typeof personLocationSchema>;

export const updateMyLocationSchema = z.strictObject({
  location: personLocationSchema,
  /** Obligatorio si la cuenta todavía no tenía país (FR-045). */
  privacyDocumentId: z.uuid().optional(),
  version: z.int().min(1),
});
export type UpdateMyLocation = z.infer<typeof updateMyLocationSchema>;

export const LocationProblemCode = {
  LOCATION_INVALID: 'LOCATION_INVALID',
  PRIVACY_NOTICE_REQUIRED: 'PRIVACY_NOTICE_REQUIRED',
  COUNTRY_REQUIRED: 'COUNTRY_REQUIRED',
} as const;
