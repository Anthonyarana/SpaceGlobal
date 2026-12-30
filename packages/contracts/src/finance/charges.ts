// R4 T541: cobro simulado, de reservas a finanzas (specs/005-reservations/contracts/internal-api.yaml).
import { z } from 'zod';

/** Lo que la persona elige que pase: no hay tarjeta ni dinero. */
export const SIMULATIONS = ['APPROVE', 'REJECT'] as const;
export type Simulation = (typeof SIMULATIONS)[number];

export const chargeRequestSchema = z.strictObject({
  /** Lo crea el navegador. Repetirlo devuelve lo que ya se respondió. */
  attemptId: z.uuid(),
  bookingId: z.uuid(),
  /** Lo pone reservas con lo que guardó, nunca el navegador. */
  amount: z.string().regex(/^\d{1,16}\.\d{2}$/),
  currency: z.literal('USD'),
  country: z.string().regex(/^[A-Z]{2}$/),
  timeZone: z.string().min(1).max(64),
  simulate: z.enum(SIMULATIONS),
});
export type ChargeRequest = z.infer<typeof chargeRequestSchema>;

/** `CLOSED`: la reserva se soltó sin cobrar y ya no admite cobros. */
export const chargeStateSchema = z.strictObject({
  status: z.enum(['APPROVED', 'REJECTED', 'CLOSED']),
  /** Al responder un intento rechazado: cuántos lleva la reserva (R4 fase 10). */
  rejections: z.int().positive().optional(),
});
export type ChargeState = z.infer<typeof chargeStateSchema>;
