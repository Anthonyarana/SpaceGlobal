// R3: llamadas entre servicios (specs/004-catalog/contracts/internal-api.yaml). Los dos lados validan con esto.
import { z } from 'zod';
import { roleSchema } from '../organizations/company.js';

export const catalogAccessQuerySchema = z.strictObject({ userId: z.uuid(), companyId: z.uuid() });
export type CatalogAccessQuery = z.infer<typeof catalogAccessQuerySchema>;

export const catalogEstablishmentSchema = z.strictObject({
  companyId: z.uuid(),
  establishmentId: z.uuid(),
  /** Solo para el panel del negocio; nunca sale al público. */
  name: z.string(),
  active: z.boolean(),
  country: z.string(),
  division: z.string(),
  city: z.string(),
  timeZone: z.string(),
});
export type CatalogEstablishment = z.infer<typeof catalogEstablishmentSchema>;

export const catalogAccessSchema = z.strictObject({
  role: roleSchema,
  verified: z.boolean(),
  establishments: z.array(catalogEstablishmentSchema),
});
export type CatalogAccess = z.infer<typeof catalogAccessSchema>;
