// R3 fase 7: la oferta de un recurso (FR-020 a FR-025). Contrato: specs/004-catalog/contracts/catalog-api.yaml.
import { z } from 'zod';
import { discountSchema } from './price.js';
import { publicText } from './text.js';

export const OFFER_TITLE_MAX = 120;
export const CONDITIONS_MAX = 2000;
export const MINIMUM_HOURS_MAX = 24;
export const CANCELLATIONS = ['FLEXIBLE', 'MODERATE', 'STRICT'] as const;
export const cancellationSchema = z.enum(CANCELLATIONS);
export type Cancellation = z.infer<typeof cancellationSchema>;

export const OFFER_STATUSES = ['DRAFT', 'PUBLISHED', 'PAUSED'] as const;
export const offerStatusSchema = z.enum(OFFER_STATUSES);
export type OfferStatus = z.infer<typeof offerStatusSchema>;

/** Precio final por hora y por unidad, con impuestos (FR-025). Viaja como texto: no es un número de coma flotante. */
export const moneySchema = z.strictObject({
  amount: z
    .string()
    .regex(/^(0|[1-9]\d{0,7})\.\d{2}$/)
    .refine((v) => Number(v) > 0),
  currency: z.literal('USD'),
});
export type Money = z.infer<typeof moneySchema>;

export const offerInputSchema = z.strictObject({
  title: publicText({ min: 2, max: OFFER_TITLE_MAX }),
  conditions: publicText({ min: 1, max: CONDITIONS_MAX, multiline: true, symbolsOnly: true }).optional(),
  price: moneySchema,
  minimumHours: z.int().min(1).max(MINIMUM_HOURS_MAX),
  cancellation: cancellationSchema,
  /** R4: descuento de hora ociosa; sin él o `null`, no hay. */
  discount: discountSchema.nullish(),
  /** La versión que se abrió; 0 si el recurso todavía no tiene oferta. */
  version: z.int().min(0),
});
export type OfferInput = z.infer<typeof offerInputSchema>;

/** Publicar lleva la versión que se vio: así no se publica un precio que otra persona acaba de cambiar. */
export const offerPublishSchema = z.strictObject({ version: z.int().min(1) });
export type OfferPublish = z.infer<typeof offerPublishSchema>;

export const offerSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  conditions: z.string().optional(),
  price: z.object({ amount: z.string(), currency: z.literal('USD') }),
  minimumHours: z.int(),
  cancellation: cancellationSchema,
  discount: discountSchema.optional(),
  status: offerStatusSchema,
  version: z.int().min(1),
});
export type Offer = z.infer<typeof offerSchema>;

/** Lo que puede faltar para publicar (FR-022). Llega en `errors[].field`. */
export const PUBLISH_REQUIREMENTS = [
  'OFFER',
  'PHOTO',
  'SCHEDULE',
  'MINIMUM_DOES_NOT_FIT',
  'STOCK',
  'PUBLIC_NAME',
  'ESTABLISHMENT',
] as const;
export type PublishRequirement = (typeof PUBLISH_REQUIREMENTS)[number];

export const OfferProblemCode = {
  NOT_PUBLISHABLE: 'NOT_PUBLISHABLE',
  MINIMUM_DOES_NOT_FIT: 'MINIMUM_DOES_NOT_FIT',
  /** Es la única foto de una oferta publicada que la exige. */
  PHOTO_REQUIRED: 'PHOTO_REQUIRED',
} as const;
