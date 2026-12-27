// R2B fase 6B (spec 003, US8): textos legales desde el panel y aceptación al entrar.
import { z } from 'zod';

export const LEGAL_TEXT_MAX = 20_000;
export const legalTextTypeSchema = z.enum(['TERMS', 'PRIVACY']);
export type LegalTextType = z.infer<typeof legalTextTypeSchema>;

// Saltos de línea y tabuladores sí; el resto de caracteres de control, no.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export const legalContentSchema = z
  .string()
  .transform((text) => text.replace(/\r\n?/g, '\n').trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(LEGAL_TEXT_MAX)
      .refine((text) => !CONTROL.test(text), { error: 'invalid' }),
  );

export const legalTextSchema = z.strictObject({
  type: legalTextTypeSchema,
  current: z.strictObject({ version: z.string(), content: z.string() }).nullable(),
  /** Sin publicar: solo se ve en el panel. */
  draft: z.strictObject({ content: z.string(), version: z.int(), updatedAt: z.iso.datetime({ offset: true }) }).nullable(),
  /** La que tendrá el borrador al publicarse; la pone el sistema. */
  nextVersion: z.string(),
  /** De la más reciente a la más antigua. `people`: cuántas la aceptaron (términos) o la vieron (aviso), sin nombres. */
  versions: z.array(
    z.strictObject({ version: z.string(), effectiveFrom: z.iso.datetime({ offset: true }), people: z.int().min(0) }),
  ),
});
export type LegalText = z.infer<typeof legalTextSchema>;
export const legalTextsSchema = z.strictObject({ texts: z.array(legalTextSchema) });
export type LegalTexts = z.infer<typeof legalTextsSchema>;

/** `draftVersion` nulo: todavía no había borrador. */
export const saveLegalDraftSchema = z.strictObject({ content: legalContentSchema, draftVersion: z.int().min(1).nullable() });
export type SaveLegalDraft = z.infer<typeof saveLegalDraftSchema>;
export const publishLegalTextSchema = z.strictObject({ draftVersion: z.int().min(1) });
export type PublishLegalText = z.infer<typeof publishLegalTextSchema>;

/** Los textos que la persona vio enteros, con el identificador de su versión. */
export const legalAcceptanceSchema = z
  .strictObject({ termsDocumentId: z.uuid().optional(), privacyDocumentId: z.uuid().optional() })
  .refine((v) => v.termsDocumentId !== undefined || v.privacyDocumentId !== undefined, { error: 'required' });
export type LegalAcceptance = z.infer<typeof legalAcceptanceSchema>;

export const LegalProblemCode = {
  LEGAL_ACCEPTANCE_REQUIRED: 'LEGAL_ACCEPTANCE_REQUIRED',
  LEGAL_DRAFT_CHANGED: 'LEGAL_DRAFT_CHANGED',
  LEGAL_TEXT_UNCHANGED: 'LEGAL_TEXT_UNCHANGED',
} as const;
