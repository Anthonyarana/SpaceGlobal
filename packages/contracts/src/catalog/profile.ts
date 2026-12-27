// R3: nombre público del negocio (FR-030, FR-035). Contrato: specs/004-catalog/contracts/catalog-api.yaml. La web usa
// las mismas reglas que el servidor.
import { z } from 'zod';

export const PUBLIC_NAME_MIN = 2;
export const PUBLIC_NAME_MAX = 80;

// Sin saltos de línea ni caracteres que no se ven (incluidos los que invierten el texto, y los "blancos" de braille y
// coreano, que no cuentan como espacio): sirven para dejar el nombre vacío o hacerse pasar por otro.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u034F\u115F\u1160\u2800\u3164\uFFA0]/u;
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
/** El nombre tiene caracteres que no se ven, o ninguna letra ni número. El largo da el error propio de Zod. */
export const PUBLIC_NAME_CHARACTERS = 'PUBLIC_NAME_CHARACTERS';

export const publicNameSchema = z
  .string()
  .max(200)
  .refine((v) => !INVISIBLE.test(v), { error: PUBLIC_NAME_CHARACTERS })
  .transform((v) => v.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(PUBLIC_NAME_MIN)
      .max(PUBLIC_NAME_MAX)
      .refine((v) => LETTER_OR_NUMBER.test(v), { error: PUBLIC_NAME_CHARACTERS }),
  );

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
