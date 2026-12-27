// R2B T334 a T338: revisión y decisión sobre un negocio por el personal (spec 003, US4).
// Contrato: specs/003-internal-admin/contracts/organizations-api-r2b.yaml.
import { z } from 'zod';
import { companyLocationSchema, taxpayerTypeSchema, verificationStatusSchema } from './company.js';
import { documentFormatSchema, documentTypeSchema } from './documents.js';

export const REVIEW_NOTE_MIN = 10;
export const REVIEW_NOTE_MAX = 500;
export const REVIEW_PAGE_SIZE = 20;

// Saltos de línea y tabuladores sí; el resto de caracteres de control, no.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** Motivo de observar, rechazar, suspender o reactivar (FR-021). Se guarda cifrado. */
export const reviewNoteSchema = z
  .string()
  .transform((text) => text.replace(/\r\n?/g, '\n').trim())
  .pipe(
    z
      .string()
      .min(REVIEW_NOTE_MIN)
      .max(REVIEW_NOTE_MAX)
      .refine((text) => !CONTROL.test(text), { error: 'invalid' }),
  );

/** Las versiones con las que se abrió el negocio: si alguna cambió, la acción se rechaza (FR-024). */
const seen = { version: z.int().min(1), companyVersion: z.int().min(1) };

export const documentReviewSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('APPROVE'), ...seen }),
  z.strictObject({ decision: z.literal('OBSERVE'), note: reviewNoteSchema, ...seen }),
]);
export type DocumentReview = z.infer<typeof documentReviewSchema>;

export const finishReviewSchema = z.strictObject({ ...seen });
export type FinishReview = z.infer<typeof finishReviewSchema>;

export const companyDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('APPROVE'), ...seen }),
  z.strictObject({ decision: z.literal('REJECT'), note: reviewNoteSchema, ...seen }),
  z.strictObject({ decision: z.literal('SUSPEND'), note: reviewNoteSchema, ...seen }),
  z.strictObject({ decision: z.literal('REACTIVATE'), note: reviewNoteSchema, ...seen }),
]);
export type CompanyDecision = z.infer<typeof companyDecisionSchema>;

export const reviewListSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      companyId: z.uuid(),
      legalName: z.string(),
      taxpayerType: taxpayerTypeSchema,
      status: verificationStatusSchema,
      /** Desde cuándo está en ese estado. */
      since: z.iso.datetime({ offset: true }),
    }),
  ),
  total: z.int().min(0),
  page: z.int().min(1),
});
export type ReviewList = z.infer<typeof reviewListSchema>;

export const reviewDetailSchema = z.strictObject({
  companyId: z.uuid(),
  legalName: z.string(),
  taxpayerType: taxpayerTypeSchema,
  taxId: z.string(),
  location: companyLocationSchema,
  address: z.string(),
  status: verificationStatusSchema,
  version: z.int().min(1),
  companyVersion: z.int().min(1),
  /** Suspendido y con el RUC o el tipo cambiados: al reactivarlo pasará a Pendiente (FR-023). */
  changedWhileSuspended: z.boolean(),
  /** En revisión y con todos los documentos exigidos ya revisados. */
  canFinish: z.boolean(),
  /** Solo los enviados. */
  documents: z.array(
    z.strictObject({
      id: z.uuid(),
      type: documentTypeSchema,
      format: documentFormatSchema,
      size: z.int().positive(),
      uploadedAt: z.iso.datetime({ offset: true }),
      state: z.enum(['SENT', 'APPROVED', 'OBSERVED']),
      observation: z.string().optional(),
    }),
  ),
  history: z.array(
    z.strictObject({
      status: verificationStatusSchema,
      reason: z.string(),
      responsible: z.enum(['SYSTEM', 'USER', 'STAFF']),
      occurredAt: z.iso.datetime({ offset: true }),
      note: z.string().optional(),
    }),
  ),
});
export type ReviewDetail = z.infer<typeof reviewDetailSchema>;

export const reviewSummarySchema = z.strictObject({ toReview: z.int().min(0), toDecide: z.int().min(0) });
export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

export const ReviewProblemCode = {
  /** El negocio cambió desde que se abrió. */
  REVIEW_CHANGED: 'REVIEW_CHANGED',
  /** El estado actual no admite esa acción (FR-020). */
  REVIEW_NOT_ALLOWED: 'REVIEW_NOT_ALLOWED',
  /** Faltan documentos por aceptar u observar. */
  REVIEW_INCOMPLETE: 'REVIEW_INCOMPLETE',
} as const;
