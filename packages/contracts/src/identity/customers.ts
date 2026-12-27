// R2B fase 6 (spec 003, US6; FR-029 a FR-032): buscar, bloquear y desbloquear una cuenta de cliente o propietario.
import { z } from 'zod';
import { emailSchema } from './account.js';

/** Motivos para bloquear: una lista, para no escribir datos personales en el historial (FR-031). */
export const BLOCK_REASONS = [
  'SOSPECHA_DE_FRAUDE',
  'INCUMPLIMIENTO_DE_TERMINOS',
  'CUENTA_USADA_POR_OTRA_PERSONA',
  'PEDIDO_DE_LA_PERSONA',
] as const;
export const blockReasonSchema = z.enum(BLOCK_REASONS);
export type BlockReason = z.infer<typeof blockReasonSchema>;

/** El correo va en el cuerpo, nunca en la dirección. */
export const searchCustomerSchema = z.strictObject({ email: emailSchema });
export type SearchCustomer = z.infer<typeof searchCustomerSchema>;

export const customerSchema = z.strictObject({
  id: z.string(),
  fullName: z.string(),
  status: z.enum(['ACTIVE', 'BLOCKED']),
  createdAt: z.string(),
  version: z.number().int(),
});
export type Customer = z.infer<typeof customerSchema>;

export const customerSearchResultSchema = z.strictObject({ account: customerSchema.nullable() });
export type CustomerSearchResult = z.infer<typeof customerSearchResultSchema>;

const version = z.number().int().min(1);
export const blockCustomerSchema = z.strictObject({ reason: blockReasonSchema, version });
export type BlockCustomer = z.infer<typeof blockCustomerSchema>;
export const unblockCustomerSchema = z.strictObject({ version });
export type UnblockCustomer = z.infer<typeof unblockCustomerSchema>;

/** Cuántos negocios tiene la persona. Lo responde svc-organizations, que es quien los guarda. */
export const customerCompaniesSchema = z.strictObject({ companies: z.number().int() });
export type CustomerCompanies = z.infer<typeof customerCompaniesSchema>;
