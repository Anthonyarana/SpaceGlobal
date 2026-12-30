// R3: llamadas entre servicios (specs/004-catalog/contracts/internal-api.yaml). Los dos lados validan con esto.
import { z } from 'zod';
import { roleSchema } from '../organizations/company.js';
import { cancellationSchema } from './offer.js';
import { discountSchema } from './price.js';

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
  /** R4: un negocio pendiente puede poner su nombre público; uno suspendido, no. */
  suspended: z.boolean(),
  establishments: z.array(catalogEstablishmentSchema),
});
export type CatalogAccess = z.infer<typeof catalogAccessSchema>;

/** Qué ofertas se pueden mostrar al público: se pregunta en cada consulta, con 100 pares como mucho (SC-005). */
export const VISIBILITY_PAIRS_MAX = 100;
export const catalogVisibilityQuerySchema = z.strictObject({
  pairs: z
    .array(z.strictObject({ companyId: z.uuid(), establishmentId: z.uuid() }))
    .max(VISIBILITY_PAIRS_MAX),
});
export type CatalogVisibilityQuery = z.infer<typeof catalogVisibilityQuerySchema>;
export const catalogVisibilitySchema = z.strictObject({ visible: z.array(catalogEstablishmentSchema) });
export type CatalogVisibility = z.infer<typeof catalogVisibilitySchema>;

/** R4 (FR-001): los establecimientos activos de negocios verificados en una ciudad. Solo sus ids. */
export const catalogPlacesQuerySchema = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/),
  division: z.string().regex(/^[A-Z0-9-]{1,8}$/),
  city: z.string().regex(/^[A-Z0-9-]{1,8}$/),
});
export type CatalogPlacesQuery = z.infer<typeof catalogPlacesQuerySchema>;
export const catalogPlacesSchema = z.strictObject({ establishmentIds: z.array(z.uuid()) });
export type CatalogPlaces = z.infer<typeof catalogPlacesSchema>;

/** R4: reservas pide al catálogo la oferta que se puede guardar ahora. */
export const bookableOfferQuerySchema = z.strictObject({ offerId: z.uuid() });
export type BookableOfferQuery = z.infer<typeof bookableOfferQuerySchema>;
export const bookableOfferSchema = z.strictObject({
  offerId: z.uuid(),
  resourceId: z.uuid(),
  companyId: z.uuid(),
  establishmentId: z.uuid(),
  title: z.string(),
  price: z.string().regex(/^\d{1,8}\.\d{2}$/),
  discount: discountSchema.nullable(),
  minimumHours: z.int().min(1).max(24),
  cancellation: cancellationSchema,
  conditions: z.string().nullable(),
  isSpace: z.boolean(),
  /** Unidades que se ofrecen, por su número; en lo que no tiene código, sus lugares. */
  unitIds: z.array(z.uuid()),
  /** Aforo en un espacio; en lo demás, cuántas se ofrecen. */
  total: z.int().min(0),
  country: z.string().length(2),
  timeZone: z.string(),
});
export type BookableOffer = z.infer<typeof bookableOfferSchema>;

/** R4 fase 7: reservas pide los nombres públicos de los negocios que reservan. Los que no tienen no vienen. */
export const businessNamesQuerySchema = z.strictObject({ companyIds: z.array(z.uuid()).min(1).max(100) });
export type BusinessNamesQuery = z.infer<typeof businessNamesQuerySchema>;
export const businessNamesSchema = z.strictObject({
  names: z.array(z.strictObject({ companyId: z.uuid(), publicName: z.string() })),
});
export type BusinessNames = z.infer<typeof businessNamesSchema>;
