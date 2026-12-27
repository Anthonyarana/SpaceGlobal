// R3 fase 3: recursos del catálogo y sus fotos (FR-001 a FR-003, FR-006, FR-024). Contrato:
// specs/004-catalog/contracts/catalog-api.yaml. La web usa las mismas reglas que el servidor. Por ahora solo se
// registran espacios; las demás clases llegan en la fase 4.
import { z } from 'zod';
import { publicText } from './text.js';

export const RESOURCE_KINDS = ['SPACE', 'EQUIPMENT', 'FURNITURE', 'LOGISTICS', 'TECHNICAL_STAFF'] as const;
export const resourceKindSchema = z.enum(RESOURCE_KINDS);
export type ResourceKind = z.infer<typeof resourceKindSchema>;

export const categorySchema = z.object({ code: z.string(), kind: resourceKindSchema, name: z.string() });
export type Category = z.infer<typeof categorySchema>;
export const categoriesSchema = z.object({ items: z.array(categorySchema) });

export const RESOURCE_NAME_MAX = 120;
export const DESCRIPTION_MAX = 2000;
export const FLOOR_MAX = 20;
export const FEATURE_NAME_MAX = 60;
export const FEATURE_VALUE_MAX = 120;
export const FEATURES_MAX = 20;
export const ALT_TEXT_MAX = 160;
export const PHOTOS_MAX = 10;
/** Topes técnicos, para que no entren números sin sentido. */
export const CAPACITY_MAX = 100_000;
export const AREA_MAX = 1_000_000;

export const resourceNameSchema = publicText({ min: 2, max: RESOURCE_NAME_MAX });
export const descriptionSchema = publicText({ min: 2, max: DESCRIPTION_MAX, multiline: true });
export const altTextSchema = publicText({ min: 0, max: ALT_TEXT_MAX, symbolsOnly: true });

const featureSchema = z.strictObject({
  name: publicText({ min: 1, max: FEATURE_NAME_MAX }),
  value: publicText({ min: 1, max: FEATURE_VALUE_MAX, symbolsOnly: true }).optional(),
});

export const spaceSchema = z.strictObject({
  capacity: z.int().min(1).max(CAPACITY_MAX),
  areaM2: z
    .number()
    .positive()
    .max(AREA_MAX)
    .transform((v) => Math.round(v * 100) / 100)
    .pipe(z.number().positive())
    .optional(),
  floor: publicText({ min: 1, max: FLOOR_MAX, symbolsOnly: true }).optional(),
  features: z.array(featureSchema).max(FEATURES_MAX).default([]),
});
export type Space = z.infer<typeof spaceSchema>;

const categoryCode = z.string().min(1).max(40);

export const resourceInputSchema = z.strictObject({
  /** Lo crea el navegador: repetir el registro, si se perdió la respuesta, no crea otro. */
  id: z.uuid(),
  kind: z.literal('SPACE'),
  categoryCode,
  establishmentId: z.uuid(),
  name: resourceNameSchema,
  description: descriptionSchema,
  space: spaceSchema,
});
export type ResourceInput = z.infer<typeof resourceInputSchema>;

/** Solo lo que cambia, sobre la versión que se abrió. `space` reemplaza todos los datos del espacio. */
export const resourceUpdateSchema = z.strictObject({
  version: z.int().min(1),
  categoryCode: categoryCode.optional(),
  establishmentId: z.uuid().optional(),
  name: resourceNameSchema.optional(),
  description: descriptionSchema.optional(),
  space: spaceSchema.optional(),
});
export type ResourceUpdate = z.infer<typeof resourceUpdateSchema>;

export const photoUpdateSchema = z
  .strictObject({ position: z.int().min(1).max(PHOTOS_MAX).optional(), altText: altTextSchema.optional() })
  .refine((v) => v.position !== undefined || v.altText !== undefined);
export type PhotoUpdate = z.infer<typeof photoUpdateSchema>;

export const resourcePhotoSchema = z.object({ id: z.uuid(), altText: z.string(), width: z.int(), height: z.int() });
export type ResourcePhoto = z.infer<typeof resourcePhotoSchema>;
export const resourcePhotosSchema = z.object({ photos: z.array(resourcePhotoSchema) });

export const resourceSchema = z.object({
  id: z.uuid(),
  kind: resourceKindSchema,
  categoryCode: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.int().min(1),
  space: z.object({
    capacity: z.int(),
    areaM2: z.number().optional(),
    floor: z.string().optional(),
    features: z.array(z.object({ name: z.string(), value: z.string().optional() })),
  }),
  /** Como está ahora en organizaciones. `null` si ya no existe. */
  establishment: z
    .object({
      id: z.uuid(),
      name: z.string(),
      active: z.boolean(),
      country: z.string(),
      division: z.string(),
      city: z.string(),
      timeZone: z.string(),
    })
    .nullable(),
  photos: z.array(resourcePhotoSchema),
});
export type Resource = z.infer<typeof resourceSchema>;

export const resourceSummarySchema = z.object({
  id: z.uuid(),
  kind: resourceKindSchema,
  categoryCode: z.string(),
  name: z.string(),
  establishmentName: z.string().nullable(),
  establishmentActive: z.boolean(),
  photo: resourcePhotoSchema.nullable(),
  photoCount: z.int().min(0),
});
export type ResourceSummary = z.infer<typeof resourceSummarySchema>;
export const resourceListSchema = z.object({ items: z.array(resourceSummarySchema) });
