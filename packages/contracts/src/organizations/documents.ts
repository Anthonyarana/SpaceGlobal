// R2B T323: documentos para verificar un negocio. Contrato: specs/003-internal-admin/contracts/organizations-api-r2b.yaml.
import { z } from 'zod';
import { verificationStatusSchema } from './company.js';
import type { TaxpayerType } from './tax-id.js';

export const DOCUMENT_TYPES = [
  'RUC',
  'NATIONAL_ID',
  'PASSPORT',
  'APPOINTMENT',
  'REPRESENTATIVE_ID',
  'DESIGNATION',
  'AUTHORITY_ID',
] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof documentTypeSchema>;

export const DOCUMENT_FORMATS = ['PDF', 'JPG', 'PNG'] as const;
export const documentFormatSchema = z.enum(DOCUMENT_FORMATS);
export type DocumentFormat = z.infer<typeof documentFormatSchema>;

/** 5 MB (FR-016). Nginx usa el mismo límite en la ruta de documentos. */
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

/** Documentos exigidos por tipo de contribuyente (spec 003, FR-015). */
const ECUADOR: Record<TaxpayerType, readonly DocumentType[]> = {
  NATURAL_PERSON: ['RUC', 'NATIONAL_ID'],
  FOREIGNER_WITHOUT_ID_CARD: ['RUC', 'PASSPORT'],
  PRIVATE_COMPANY: ['RUC', 'APPOINTMENT', 'REPRESENTATIVE_ID'],
  PUBLIC_ENTITY: ['RUC', 'DESIGNATION', 'AUTHORITY_ID'],
};

/** Por país y tipo (principio VIII). Hoy solo Ecuador; otro país agrega su tabla aquí. */
export function requiredDocuments(_country: string, taxpayerType: TaxpayerType): readonly DocumentType[] {
  return ECUADOR[taxpayerType];
}

export const documentStateSchema = z.enum(['UPLOADED', 'SENT', 'APPROVED', 'OBSERVED']);
export type DocumentState = z.infer<typeof documentStateSchema>;

export const companyDocumentSchema = z.object({
  type: documentTypeSchema,
  /** Si quien administra puede subirlo o reemplazarlo ahora. */
  canUpload: z.boolean(),
  file: z
    .object({
      format: documentFormatSchema,
      size: z.int().positive(),
      uploadedAt: z.iso.datetime({ offset: true }),
      state: documentStateSchema,
      /** Motivo de la observación; solo si el estado es OBSERVED. */
      observation: z.string().optional(),
    })
    .optional(),
});
export type CompanyDocument = z.infer<typeof companyDocumentSchema>;

export const companyDocumentsSchema = z.object({
  status: verificationStatusSchema,
  /** Cambia con cada documento o cambio de estado; se envía al pedir la revisión. */
  version: z.int().min(1),
  canSubmit: z.boolean(),
  documents: z.array(companyDocumentSchema),
});
export type CompanyDocuments = z.infer<typeof companyDocumentsSchema>;

export const submitVerificationSchema = z.strictObject({ version: z.int().min(1) });
export type SubmitVerification = z.infer<typeof submitVerificationSchema>;

export const DocumentProblemCode = {
  PRIVACY_NOTICE_NOT_SHOWN: 'PRIVACY_NOTICE_NOT_SHOWN',
  DOCUMENTS_LOCKED: 'DOCUMENTS_LOCKED',
  DOCUMENT_NOT_REQUIRED: 'DOCUMENT_NOT_REQUIRED',
  DOCUMENT_TYPE_NOT_ALLOWED: 'DOCUMENT_TYPE_NOT_ALLOWED',
  DOCUMENT_DAMAGED: 'DOCUMENT_DAMAGED',
  DOCUMENT_TOO_LARGE: 'DOCUMENT_TOO_LARGE',
  DOCUMENT_INCOMPLETE: 'DOCUMENT_INCOMPLETE',
  UPLOADS_BUSY: 'UPLOADS_BUSY',
  DOCUMENTS_MISSING: 'DOCUMENTS_MISSING',
} as const;
