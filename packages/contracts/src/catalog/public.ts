// R3 fase 7: lo que ve cualquiera, sin cuenta (FR-030 a FR-032, SC-004). Los esquemas son estrictos: lo que no está en
// la lista no sale. Nunca lleva dirección, establecimiento, razón social, RUC ni ids de personas o de negocios.
import { z } from 'zod';
import { cancellationSchema, MINIMUM_HOURS_MAX, moneySchema } from './offer.js';
import { discountSchema, priceLineSchema } from './price.js';
import { resourceKindSchema } from './resource.js';
import { isPeriod } from '../reservations/availability.js';
import { minutesBetween } from '../reservations/local.js';
import { localDateTimeSchema } from '../reservations/schedule.js';

export const PUBLIC_PAGE_SIZE = 20;

/** Las categorías de la primera pantalla. Sin herramientas. */
export const PUBLIC_TYPES = [
  'rooms',
  'offices',
  'auditoriums',
  'equipment',
  'furniture',
  'staff',
  'logistics',
] as const;
export type PublicType = (typeof PUBLIC_TYPES)[number];

/** Lo máximo que se puede pedir de personas o unidades: el aforo más grande que se puede registrar. */
export const SEARCH_QUANTITY_MAX = 100_000;

const code = z.string().regex(/^[A-Z0-9-]{1,8}$/);
/** Un precio por hora escrito en la dirección: "10" o "10.50". */
export const searchPriceSchema = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/);
export const searchQuantitySchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/)
  .transform(Number)
  .pipe(z.int().max(SEARCH_QUANTITY_MAX));

/** Se busca lo que se puede reservar: hasta 24 horas seguidas. */
export const isSearchPeriod = (from: string | undefined, to: string | undefined) => {
  if (!from || !to) return false;
  const minutes = minutesBetween(from, to);
  return minutes > 0 && minutes <= MINIMUM_HOURS_MAX * 60;
};

/** R4 (FR-001): todos los filtros son opcionales; país, provincia y ciudad van juntos. */
export const publicListQuerySchema = z
  .strictObject({
    cursor: z.string().min(1).max(200).optional(),
    type: z.enum(PUBLIC_TYPES).optional(),
    country: z.string().regex(/^[A-Z]{2}$/).optional(),
    division: code.optional(),
    city: code.optional(),
    /** Personas en un espacio; unidades o quienes atienden a la vez en lo demás. */
    quantity: searchQuantitySchema.optional(),
    /** Precio por hora publicado, con los extremos incluidos. */
    minPrice: searchPriceSchema.optional(),
    maxPrice: searchPriceSchema.optional(),
    /** Fecha y hora del lugar, en medias horas. Van juntas; el fin puede ser del día siguiente. */
    from: localDateTimeSchema.optional(),
    to: localDateTimeSchema.optional(),
  })
  .superRefine((query, context) => {
    if ((query.from !== undefined || query.to !== undefined) && !isSearchPeriod(query.from, query.to)) {
      context.addIssue({ code: 'custom', path: ['to'], message: 'PERIOD' });
    }
    const place = [query.country, query.division, query.city].filter((v) => v !== undefined).length;
    if (place !== 0 && place !== 3) context.addIssue({ code: 'custom', path: ['city'], message: 'PLACE_INCOMPLETE' });
    if (query.minPrice !== undefined && query.maxPrice !== undefined && Number(query.minPrice) > Number(query.maxPrice)) {
      context.addIssue({ code: 'custom', path: ['maxPrice'], message: 'PRICE_RANGE' });
    }
  });
export type PublicListQuery = z.infer<typeof publicListQuerySchema>;

const photo = z.strictObject({ id: z.uuid(), altText: z.string() });
export type PublicPhoto = z.infer<typeof photo>;

/** Un total puede tener más cifras que un precio por hora: son muchas horas y unidades. */
const totalSchema = z.strictObject({ amount: z.string().regex(/^\d{1,16}\.\d{2}$/), currency: z.literal('USD') });

export const publicCardSchema = z.strictObject({
  id: z.uuid(),
  kind: resourceKindSchema,
  categoryCode: z.string(),
  title: z.string(),
  country: z.string(),
  division: z.string(),
  city: z.string(),
  price: moneySchema,
  /** Lo que se pagaría por el horario buscado. Solo al buscar con fecha. */
  total: totalSchema.optional(),
  businessName: z.string(),
  logoId: z.uuid().nullable(),
  photo: photo.nullable(),
});
export type PublicCard = z.infer<typeof publicCardSchema>;

export const publicListSchema = z.strictObject({
  items: z.array(publicCardSchema).max(PUBLIC_PAGE_SIZE),
  /** `null` si no hay más. Puede venir aunque la parte traiga menos de 20. */
  next: z.string().nullable(),
});
export type PublicList = z.infer<typeof publicListSchema>;

export const publicOfferSchema = z.strictObject({
  card: publicCardSchema,
  description: z.string(),
  conditions: z.string().optional(),
  minimumHours: z.int(),
  cancellation: cancellationSchema,
  discount: discountSchema.optional(),
  timeZone: z.string(),
  quantity: z.int(),
  space: z
    .strictObject({
      capacity: z.int(),
      areaM2: z.number().optional(),
      floor: z.string().optional(),
      features: z.array(z.strictObject({ name: z.string(), value: z.string().optional() })),
    })
    .optional(),
  photos: z.array(photo),
  /** `null` si no se pudo consultar. */
  weeklyHours: z
    .array(z.strictObject({ day: z.int(), start: z.string(), durationMinutes: z.int() }))
    .nullable(),
  /** Solo en un espacio: las otras ofertas del mismo negocio en la ciudad. */
  related: z.array(publicCardSchema),
});
export type PublicOffer = z.infer<typeof publicOfferSchema>;

/** R4 (FR-002 a FR-004): la cuadrícula de un día y el total de un periodo, en hora del lugar. */
export const availabilityRequestSchema = z.strictObject({
  date: z.string().refine((v) => localDateTimeSchema.safeParse(`${v}T00:00`).success),
  quantity: searchQuantitySchema.optional(),
});
export type AvailabilityRequest = z.infer<typeof availabilityRequestSchema>;

export const SLOT_STATES = ['FREE', 'OFF_PEAK', 'TAKEN'] as const;
export type SlotState = (typeof SLOT_STATES)[number];

export const publicAvailabilitySchema = z.strictObject({
  timeZone: z.string(),
  minimumHours: z.int(),
  /** Las medias horas de atención del día pedido y del siguiente, para cruzar la medianoche. */
  slots: z.array(z.strictObject({ start: z.string(), state: z.enum(SLOT_STATES) })),
});
export type PublicAvailability = z.infer<typeof publicAvailabilitySchema>;

export const quoteRequestSchema = z
  .strictObject({ from: localDateTimeSchema, to: localDateTimeSchema, quantity: searchQuantitySchema.optional() })
  .refine((query) => isPeriod(query.from, query.to), { path: ['to'], message: 'PERIOD' });
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

/** La primera regla que no se cumple. */
export const QUOTE_REASONS = [
  'MINIMUM_HOURS',
  'MAXIMUM_HOURS',
  'CLOSED',
  'TOO_SOON',
  'TOO_FAR',
  'TAKEN',
  'QUANTITY',
] as const;
export type QuoteReason = (typeof QUOTE_REASONS)[number];

export const quoteSchema = z.strictObject({
  total: z.string(),
  currency: z.literal('USD'),
  breakdown: z.array(priceLineSchema),
  available: z.boolean(),
  reason: z.enum(QUOTE_REASONS).optional(),
});
export type Quote = z.infer<typeof quoteSchema>;
