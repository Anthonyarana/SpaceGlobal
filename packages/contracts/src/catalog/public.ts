// R3 fase 7: lo que ve cualquiera, sin cuenta (FR-030 a FR-032, SC-004). Los esquemas son estrictos: lo que no está en
// la lista no sale. Nunca lleva dirección, establecimiento, razón social, RUC ni ids de personas o de negocios.
import { z } from 'zod';
import { cancellationSchema, moneySchema } from './offer.js';
import { resourceKindSchema } from './resource.js';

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

export const publicListQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(200).optional(),
  type: z.enum(PUBLIC_TYPES).optional(),
});
export type PublicListQuery = z.infer<typeof publicListQuerySchema>;

const photo = z.strictObject({ id: z.uuid(), altText: z.string() });
export type PublicPhoto = z.infer<typeof photo>;

export const publicCardSchema = z.strictObject({
  id: z.uuid(),
  kind: resourceKindSchema,
  categoryCode: z.string(),
  title: z.string(),
  country: z.string(),
  division: z.string(),
  city: z.string(),
  price: moneySchema,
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
