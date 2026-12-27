// R2 T181: estado de verificación de un negocio y su historial. Contrato: Verification de organizations-api.yaml.
import { z } from 'zod';
import { verificationStatusSchema } from './company.js';

export const verificationEntrySchema = z.object({
  status: verificationStatusSchema,
  /** STAFF: personal de SpaceGlobal; se muestra como "SpaceGlobal", sin nombre (spec 003, FR-025). */
  responsible: z.enum(['SYSTEM', 'USER', 'STAFF']),
  responsibleName: z.string().optional(),
  /** Código del motivo; la pantalla pone el texto. */
  reason: z.string(),
  /** Lo que escribió el personal al rechazar, suspender o reactivar; solo para quien administra. */
  note: z.string().optional(),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type VerificationEntry = z.infer<typeof verificationEntrySchema>;

export const verificationSchema = z.object({
  status: verificationStatusSchema,
  /** Clave del texto que explica lo que permite el estado. */
  explanation: z.string(),
  /** Solo para quien administra; del más reciente al más antiguo. */
  history: z.array(verificationEntrySchema).optional(),
});
export type Verification = z.infer<typeof verificationSchema>;
