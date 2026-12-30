// R2 T170: negocio (en la base, "empresa"). Contrato: CompanyInput, CompanyUpdate, CompanySummary y Company de
// organizations-api.yaml. Las longitudes son las de antes de cifrar (data-model.md §3).
import { z } from 'zod';
import { TAXPAYER_TYPES, taxIdProblem } from './tax-id.js';

export const taxpayerTypeSchema = z.enum(TAXPAYER_TYPES);
export const legalNameSchema = z.string().trim().min(2).max(300);
export const addressSchema = z.string().trim().min(5).max(300);
export const taxIdInputSchema = z.string().trim().min(1).max(20);

/** A diferencia de la persona, un negocio necesita provincia y ciudad (FR-011). */
export const companyLocationSchema = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/),
  division: z.string().min(1).max(8),
  city: z.string().min(1).max(8),
});
export type CompanyLocation = z.infer<typeof companyLocationSchema>;

export const companyInputSchema = z
  .strictObject({
    legalName: legalNameSchema,
    taxpayerType: taxpayerTypeSchema,
    taxId: taxIdInputSchema,
    location: companyLocationSchema,
    address: addressSchema,
  })
  .superRefine((v, ctx) => {
    const code = taxIdProblem(v.taxpayerType, v.taxId);
    if (code) ctx.addIssue({ code: 'custom', path: ['taxId'], params: { code }, message: code });
  });
export type CompanyInput = z.infer<typeof companyInputSchema>;

/** El RUC se comprueba en el servidor con el tipo que quede después de la corrección. */
export const companyUpdateSchema = z.strictObject({
  version: z.int().min(1),
  legalName: legalNameSchema.optional(),
  taxpayerType: taxpayerTypeSchema.optional(),
  taxId: taxIdInputSchema.optional(),
  location: companyLocationSchema.optional(),
  address: addressSchema.optional(),
});
export type CompanyUpdate = z.infer<typeof companyUpdateSchema>;

export const roleSchema = z.enum(['ADMINISTRATOR', 'MEMBER']);
export type CompanyRole = z.infer<typeof roleSchema>;
export const verificationStatusSchema = z.enum([
  'PENDING',
  'IN_REVIEW',
  'OBSERVED',
  'AWAITING_DECISION',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const companySummarySchema = z.object({
  id: z.uuid(),
  legalName: z.string(),
  myRole: roleSchema,
  verificationStatus: verificationStatusSchema,
  /** R4: puedo reservar a su nombre (administro o me autorizaron, y no está suspendido). Lo trae la lista. */
  canBook: z.boolean().optional(),
});
export type CompanySummary = z.infer<typeof companySummarySchema>;
export const companySummariesSchema = z.array(companySummarySchema);

export const companySchema = companySummarySchema.extend({
  taxpayerType: taxpayerTypeSchema,
  taxId: z.string(),
  location: companyLocationSchema,
  address: z.string(),
  version: z.int(),
});
export type Company = z.infer<typeof companySchema>;

export const CompanyProblemCode = {
  TAX_ID_ALREADY_REGISTERED: 'TAX_ID_ALREADY_REGISTERED',
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  LAST_ADMINISTRATOR: 'LAST_ADMINISTRATOR',
  /** R4: quien administra ya reserva por su papel; no hay permiso que darle. */
  ADMINISTRATOR: 'ADMINISTRATOR',
  ALREADY_MEMBER: 'ALREADY_MEMBER',
  INVITATION_NOT_AVAILABLE: 'INVITATION_NOT_AVAILABLE',
  INVITATION_NOT_PENDING: 'INVITATION_NOT_PENDING',
} as const;
