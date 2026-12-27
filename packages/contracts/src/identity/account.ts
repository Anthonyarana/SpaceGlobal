// T039: esquemas de registro y de datos propios (FR-001 a FR-006). Contrato: identity-api.yaml,
// components.schemas.CreateAccount, Me y LegalDocument. Los usan svc-identity (validación en el servidor)
// y la web (formularios), así las reglas no se duplican (research.md §2).
import { z } from 'zod';
import { accessFields } from './access.js';
import { personLocationSchema } from './location.js';

/** Códigos de error de campo propios (los de Zod, como "too_small", se usan tal cual para el resto). */
export const FieldCode = {
  PASSWORD_TOO_SHORT: 'PASSWORD_TOO_SHORT',
  PASSWORD_TOO_LONG: 'PASSWORD_TOO_LONG',
  PASSWORD_TOO_COMMON: 'PASSWORD_TOO_COMMON',
  PASSWORD_CONTAINS_PLATFORM_NAME: 'PASSWORD_CONTAINS_PLATFORM_NAME',
  INVALID_LOCALE: 'INVALID_LOCALE',
  INVALID_TIME_ZONE: 'INVALID_TIME_ZONE',
} as const;
export type FieldCode = (typeof FieldCode)[keyof typeof FieldCode];

/** Códigos de problema (Problem.code) del registro. */
export const AccountProblemCode = {
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  LEGAL_DOCUMENT_NOT_CURRENT: 'LEGAL_DOCUMENT_NOT_CURRENT',
} as const;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const DEFAULT_LOCALE = 'es-EC';
export const DEFAULT_TIME_ZONE = 'America/Guayaquil';

/** Longitud en caracteres (puntos de código), no en unidades UTF-16: un emoji cuenta como uno. */
export const characterCount = (value: string): number => [...value].length;

/**
 * FR-003: entre 12 y 128 caracteres, sin exigir mayúsculas, números ni símbolos. Se acepta exactamente como se
 * escribió: no se recorta ni se normaliza. La lista de contraseñas comunes (FR-004) se revisa en el servidor.
 */
export const newPasswordSchema = z.string().check((ctx) => {
  const length = characterCount(ctx.value);
  if (length < PASSWORD_MIN_LENGTH) {
    ctx.issues.push({ code: 'custom', input: ctx.value, message: FieldCode.PASSWORD_TOO_SHORT, params: { code: FieldCode.PASSWORD_TOO_SHORT } });
  } else if (length > PASSWORD_MAX_LENGTH) {
    ctx.issues.push({ code: 'custom', input: ctx.value, message: FieldCode.PASSWORD_TOO_LONG, params: { code: FieldCode.PASSWORD_TOO_LONG } });
  }
});

/** Correo: sin espacios al inicio o al final; las mayúsculas se conservan (la huella usa minúsculas). */
export const emailSchema = z.string().trim().max(254).pipe(z.email());

export const fullNameSchema = z
  .string()
  .trim()
  .refine((v) => characterCount(v) >= 2, { error: 'too_small' })
  .refine((v) => characterCount(v) <= 200, { error: 'too_big' });

/** Teléfono en formato E.164, opcional. */
export const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/).nullable();

function isLocale(value: string): boolean {
  if (!/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(value)) return false;
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value.includes('/') || value === 'UTC';
  } catch {
    return false;
  }
}

/** BCP 47 */
export const localeSchema = z
  .string()
  .max(35)
  .refine(isLocale, { error: FieldCode.INVALID_LOCALE, params: { code: FieldCode.INVALID_LOCALE } });

/** IANA */
export const timeZoneSchema = z
  .string()
  .max(80)
  .refine(isTimeZone, { error: FieldCode.INVALID_TIME_ZONE, params: { code: FieldCode.INVALID_TIME_ZONE } });

export const createAccountSchema = z.strictObject({
  fullName: fullNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  phone: phoneSchema.optional(),
  locale: localeSchema.optional(),
  timeZone: timeZoneSchema.optional(),
  /** R2 FR-006: el país es obligatorio. */
  location: personLocationSchema,
  /** FR-005: declaración de mayoría de edad. */
  isAdult: z.literal(true),
  /** FR-005: aceptación de la versión vigente de los términos. */
  termsDocumentId: z.uuid(),
  /** FR-006: versión del aviso de privacidad que se mostró. */
  privacyDocumentId: z.uuid(),
});
export type CreateAccount = z.infer<typeof createAccountSchema>;

export const meSchema = z.strictObject({
  id: z.uuid(),
  fullName: z.string().min(2).max(200),
  email: z.email().max(254),
  emailConfirmed: z.boolean(),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable(),
  locale: z.string().max(35),
  timeZone: z.string().max(80),
  roles: z.array(z.string()),
  version: z.int().min(1),
  /** R2: nulo en las cuentas anteriores que todavía no eligieron país. */
  location: personLocationSchema.nullable(),
  countryRequired: z.boolean(),
  /** Textos vigentes que todavía debe aceptar (términos) o ver (aviso); vacío para el personal (FR-041). */
  pendingLegal: z.array(z.enum(['TERMS', 'PRIVACY'])).default([]),
  /** R2B: cliente o personal de SpaceGlobal, y sus permisos vigentes. */
  ...accessFields,
});
export type Me = z.infer<typeof meSchema>;

export const legalDocumentTypeSchema = z.enum(['TERMS', 'PRIVACY', 'ADULTHOOD']);
export type LegalDocumentType = z.infer<typeof legalDocumentTypeSchema>;

export const legalDocumentSchema = z.strictObject({
  id: z.uuid(),
  type: legalDocumentTypeSchema,
  version: z.string(),
  locale: z.string().max(35),
  content: z.string(),
  isDraft: z.boolean(),
});
export type LegalDocument = z.infer<typeof legalDocumentSchema>;

export const legalDocumentsSchema = z.array(legalDocumentSchema);
