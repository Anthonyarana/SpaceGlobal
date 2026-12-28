// R3 fase 3: recursos del catálogo y sus fotos (FR-001 a FR-003, FR-006, FR-024). Contrato:
// specs/004-catalog/contracts/catalog-api.yaml. La web usa las mismas reglas que el servidor. Fase 4: equipos y
// mobiliario (con unidades), servicios y personal (con la atención simultánea).
import { z } from 'zod';
import { offerSchema, offerStatusSchema } from './offer.js';
import { publicText } from './text.js';

export const RESOURCE_KINDS = ['SPACE', 'EQUIPMENT', 'FURNITURE', 'LOGISTICS', 'TECHNICAL_STAFF'] as const;
export const resourceKindSchema = z.enum(RESOURCE_KINDS);
export type ResourceKind = z.infer<typeof resourceKindSchema>;

/** Las que tienen una unidad con código por cada objeto (FR-004). */
export const UNIT_KINDS = ['EQUIPMENT', 'FURNITURE'] as const;
export const hasUnits = (kind: ResourceKind) => (UNIT_KINDS as readonly ResourceKind[]).includes(kind);
/** Las que dicen cuántos pueden atender a la vez. Sin unidades, y la foto es opcional. */
export const isService = (kind: ResourceKind) => kind === 'LOGISTICS' || kind === 'TECHNICAL_STAFF';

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
/** Unidades de un recurso, o cuántos atiende a la vez un servicio. */
export const QUANTITY_MAX = 1000;
export const UNIT_CODE_MAX = 40;
export const UNITS_PAGE_SIZE = 50;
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

const quantity = z.int().min(1).max(QUANTITY_MAX);

const commonInput = {
  /** Lo crea el navegador: repetir el registro, si se perdió la respuesta, no crea otro. */
  id: z.uuid(),
  categoryCode,
  establishmentId: z.uuid(),
  name: resourceNameSchema,
  description: descriptionSchema,
};

export const resourceInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...commonInput, kind: z.literal('SPACE'), space: spaceSchema }),
  z.strictObject({ ...commonInput, kind: z.enum(['EQUIPMENT', 'FURNITURE', 'LOGISTICS', 'TECHNICAL_STAFF']), quantity }),
]);
export type ResourceInput = z.infer<typeof resourceInputSchema>;

/** Solo lo que cambia, sobre la versión que se abrió. `space` reemplaza todos los datos del espacio. */
export const resourceUpdateSchema = z.strictObject({
  version: z.int().min(1),
  categoryCode: categoryCode.optional(),
  establishmentId: z.uuid().optional(),
  name: resourceNameSchema.optional(),
  description: descriptionSchema.optional(),
  space: spaceSchema.optional(),
  /** Solo en servicios y personal: la de equipos y mobiliario cambia con movimientos de inventario. */
  quantity: quantity.optional(),
});
export type ResourceUpdate = z.infer<typeof resourceUpdateSchema>;

export const unitCodeSchema = publicText({ min: 1, max: UNIT_CODE_MAX });
/** `previousCode` es el que se veía al empezar a cambiarlo: así no se pisa el cambio de otra persona. */
export const unitUpdateSchema = z.strictObject({ code: unitCodeSchema, previousCode: z.string().min(1).max(UNIT_CODE_MAX) });
export type UnitUpdate = z.infer<typeof unitUpdateSchema>;
export const unitPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });

export const unitSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  /** Dónde está. Se compara por aquí: dos establecimientos pueden llamarse igual. */
  establishmentId: z.uuid(),
  establishmentName: z.string().nullable(),
});
export type InventoryUnit = z.infer<typeof unitSchema>;
export const unitListSchema = z.object({
  items: z.array(unitSchema),
  total: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1),
});
export type UnitList = z.infer<typeof unitListSchema>;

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
  /** Solo en un espacio. */
  space: z
    .object({
      capacity: z.int(),
      areaM2: z.number().optional(),
      floor: z.string().optional(),
      features: z.array(z.object({ name: z.string(), value: z.string().optional() })),
    })
    .optional(),
  /** Unidades (equipo y mobiliario) o cuántos atiende a la vez (servicio y personal). En un espacio no viene. */
  quantity: z.int().optional(),
  /** Solo en equipos y mobiliario: cuántas hay, cuántas se ofrecen y cuántas están en otro establecimiento. */
  stock: z.object({ total: z.int(), offered: z.int(), elsewhere: z.int() }).optional(),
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
  /** La oferta, si ya se creó (fase 7). */
  offer: offerSchema.optional(),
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
  /** El estado de su oferta, si la tiene. */
  offerStatus: offerStatusSchema.optional(),
  quantity: z.int().optional(),
});
export type ResourceSummary = z.infer<typeof resourceSummarySchema>;
export const resourceListSchema = z.object({ items: z.array(resourceSummarySchema) });
