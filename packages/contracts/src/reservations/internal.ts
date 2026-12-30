// R3 fase 6: llamadas entre catálogo y reservas (specs/004-catalog/contracts/internal-api.yaml).
import { z } from 'zod';
import { roleSchema } from '../organizations/company.js';
import { scheduleRangeSchema, WEEK_MINUTES } from './schedule.js';

export const resourceAccessQuerySchema = z.strictObject({ userId: z.uuid(), resourceId: z.uuid() });
export type ResourceAccessQuery = z.infer<typeof resourceAccessQuerySchema>;

export const resourceAccessSchema = z.strictObject({
  role: roleSchema,
  /** Administra un negocio verificado. */
  canEdit: z.boolean(),
  timeZone: z.string(),
  published: z.boolean(),
  minimumHours: z.int().min(1).max(24).nullable(),
  unitIds: z.array(z.uuid()),
});
export type ResourceAccess = z.infer<typeof resourceAccessSchema>;

export const scheduleSummaryQuerySchema = z.strictObject({ resourceId: z.uuid() });
export type ScheduleSummaryQuery = z.infer<typeof scheduleSummaryQuerySchema>;

export const scheduleSummarySchema = z.strictObject({
  ranges: z.array(scheduleRangeSchema),
  longestMinutes: z.int().min(0).max(WEEK_MINUTES),
});
export type ScheduleSummary = z.infer<typeof scheduleSummarySchema>;

/**
 * R4: reservas pregunta a organizaciones qué es una persona: en el negocio que ofrece, si puede reservar a nombre de otro
 * y en qué negocios está (para saber qué reservas puede ver).
 */
export const bookerQuerySchema = z.strictObject({
  userId: z.uuid(),
  offeringCompanyId: z.uuid().optional(),
  onBehalfOfCompanyId: z.uuid().optional(),
});
export type BookerQuery = z.infer<typeof bookerQuerySchema>;

export const BOOKER_REFUSALS = ['NOT_AUTHORIZED', 'SUSPENDED'] as const;

export const bookerSchema = z.strictObject({
  /** `role` es `null` si la persona no es del negocio, si el negocio no existe o si no se preguntó por uno. */
  offering: z.strictObject({ role: roleSchema.nullable(), verified: z.boolean() }),
  /** Solo si se preguntó: si puede reservar a su nombre y, si no, por qué. */
  onBehalfOf: z.strictObject({ allowed: z.boolean(), reason: z.enum(BOOKER_REFUSALS).optional() }).optional(),
  /** Los negocios a los que pertenece ahora. */
  memberships: z.array(z.strictObject({ companyId: z.uuid(), role: roleSchema })),
});
export type Booker = z.infer<typeof bookerSchema>;

/** R4 6B (FR-017): la dirección de un establecimiento para quien reservó. Organizaciones registra cada consulta. */
export const placeAddressQuerySchema = z.strictObject({
  userId: z.uuid(),
  companyId: z.uuid(),
  establishmentId: z.uuid(),
  bookingId: z.uuid(),
});
export type PlaceAddressQuery = z.infer<typeof placeAddressQuerySchema>;

export const placeAddressSchema = z.strictObject({ address: z.string().min(1) });
export type PlaceAddress = z.infer<typeof placeAddressSchema>;
