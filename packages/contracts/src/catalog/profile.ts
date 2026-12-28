// R3: nombre público del negocio (FR-030, FR-035). Contrato: specs/004-catalog/contracts/catalog-api.yaml. La web usa
// las mismas reglas que el servidor.
import { z } from 'zod';
import { publicText } from './text.js';

export const PUBLIC_NAME_MIN = 2;
export const PUBLIC_NAME_MAX = 80;

/** El nombre tiene caracteres que no se ven, o ninguna letra ni número. El largo da el error propio de Zod. */
export const PUBLIC_NAME_CHARACTERS = 'PUBLIC_NAME_CHARACTERS';

export const publicNameSchema = publicText({ min: PUBLIC_NAME_MIN, max: PUBLIC_NAME_MAX, error: PUBLIC_NAME_CHARACTERS });

export const profileUpdateSchema = z.strictObject({
  publicName: publicNameSchema,
  /** La versión que se abrió; 0 si el negocio todavía no tiene perfil. */
  version: z.int().min(0),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export const profileSchema = z.object({
  publicName: z.string().nullable(),
  logoId: z.uuid().nullable(),
  version: z.int().min(0),
});
export type Profile = z.infer<typeof profileSchema>;

export const staffProfileSchema = z.object({
  publicName: z.string().nullable(),
  /** Del más reciente al más antiguo; el primero es el vigente. */
  history: z.array(z.object({ publicName: z.string(), since: z.iso.datetime({ offset: true }) })),
});
export type StaffProfile = z.infer<typeof staffProfileSchema>;

export const CatalogProblemCode = {
  COMPANY_NOT_VERIFIED: 'COMPANY_NOT_VERIFIED',
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  PHOTO_TOO_LARGE: 'PHOTO_TOO_LARGE',
  PHOTO_TYPE: 'PHOTO_TYPE',
  PHOTO_DAMAGED: 'PHOTO_DAMAGED',
  PHOTO_PIXELS: 'PHOTO_PIXELS',
  PHOTO_INCOMPLETE: 'PHOTO_INCOMPLETE',
  PHOTO_BUSY: 'PHOTO_BUSY',
  PHOTO_LIMIT: 'PHOTO_LIMIT',
  CATEGORY_INVALID: 'CATEGORY_INVALID',
  ESTABLISHMENT_INACTIVE: 'ESTABLISHMENT_INACTIVE',
  ALREADY_REGISTERED: 'ALREADY_REGISTERED',
  QUANTITY_NOT_EDITABLE: 'QUANTITY_NOT_EDITABLE',
  FIELD_NOT_ALLOWED: 'FIELD_NOT_ALLOWED',
  CODE_TAKEN: 'CODE_TAKEN',
  NOT_ENOUGH_STOCK: 'NOT_ENOUGH_STOCK',
  UNIT_NOT_AVAILABLE: 'UNIT_NOT_AVAILABLE',
  UNIT_LIMIT: 'UNIT_LIMIT',
  SAME_ESTABLISHMENT: 'SAME_ESTABLISHMENT',
  MOVEMENT_MISMATCH: 'MOVEMENT_MISMATCH',
  NO_INVENTORY: 'NO_INVENTORY',
} as const;

/** Lo más que acepta el servidor (FR-026); el navegador reduce antes lo que pese más. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_MAX_PIXELS = 25_000_000;
export const PHOTO_SIZES = ['list', 'page'] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];

/** `?version=` de las rutas que ponen o quitan una foto: la que se abrió. */
export const versionQuerySchema = z.strictObject({
  version: z.string().regex(/^\d{1,9}$/).transform(Number),
});
