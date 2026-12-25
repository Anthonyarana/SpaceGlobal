// R2 T194: equipo de un negocio. Contrato: Member y RoleChange de organizations-api.yaml. Nunca hay teléfono (FR-039).
import { z } from 'zod';
import { roleSchema } from './company.js';

export const memberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Solo si quien consulta administra. */
  email: z.string().optional(),
  role: roleSchema,
  since: z.iso.datetime({ offset: true }),
  isMe: z.boolean(),
  version: z.int(),
});
export type Member = z.infer<typeof memberSchema>;
export const membersSchema = z.array(memberSchema);

export const roleChangeSchema = z.strictObject({ role: roleSchema, version: z.int().min(1) });
export type RoleChange = z.infer<typeof roleChangeSchema>;
