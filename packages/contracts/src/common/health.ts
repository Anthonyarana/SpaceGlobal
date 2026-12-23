import { z } from 'zod';

/** `components.schemas.Health` del contrato. */
export const healthSchema = z.strictObject({
  status: z.enum(['ok', 'error']),
});
export type Health = z.infer<typeof healthSchema>;
