// R2 T187: establecimientos de un negocio. Contrato: EstablishmentInput, EstablishmentUpdate y Establishment de
// organizations-api.yaml. Las longitudes son las de antes de cifrar (data-model.md §3). Que la zona horaria sea del
// país lo comprueba el servidor con el catálogo (FR-026).
import { z } from 'zod';
import { addressSchema, companyLocationSchema } from './company.js';

export const establishmentNameSchema = z.string().trim().min(2).max(120);
export const establishmentTimeZoneSchema = z.string().min(1).max(64);

export const establishmentInputSchema = z.strictObject({
  name: establishmentNameSchema,
  location: companyLocationSchema,
  address: addressSchema,
  timeZone: establishmentTimeZoneSchema,
});
export type EstablishmentInput = z.infer<typeof establishmentInputSchema>;

export const establishmentUpdateSchema = z.strictObject({
  version: z.int().min(1),
  name: establishmentNameSchema.optional(),
  location: companyLocationSchema.optional(),
  address: addressSchema.optional(),
  timeZone: establishmentTimeZoneSchema.optional(),
  /** `false` desactiva y `true` reactiva; nunca se borra (FR-027). */
  active: z.boolean().optional(),
});
export type EstablishmentUpdate = z.infer<typeof establishmentUpdateSchema>;

export const establishmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  location: companyLocationSchema,
  address: z.string(),
  timeZone: z.string(),
  active: z.boolean(),
  version: z.int(),
});
export type Establishment = z.infer<typeof establishmentSchema>;
export const establishmentsSchema = z.array(establishmentSchema);
