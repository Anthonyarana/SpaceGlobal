// R4 fase 9 (specs/005-reservations/contracts/events.yaml): avisos entre servicios. Solo ids, sin datos personales.
import { z } from 'zod';

/** El Redis Stream donde organizaciones publica lo suyo. */
export const ORGANIZATIONS_STREAM = 'spaceglobal.organizations';
export const COMPANY_SUSPENDED = 'company.suspended';

export const companySuspendedSchema = z.strictObject({
  /** El consumidor lo anota: repetido no hace nada. */
  eventId: z.uuid(),
  type: z.literal(COMPANY_SUSPENDED),
  version: z.literal(1),
  occurredAt: z.iso.datetime(),
  data: z.strictObject({ companyId: z.uuid() }),
});
export type CompanySuspended = z.infer<typeof companySuspendedSchema>;

/** El repaso de reservas, por si Redis perdió alguno: los avisos posteriores al último que vio. */
export const suspensionsQuerySchema = z.strictObject({ afterEventId: z.uuid().optional() });
export type SuspensionsQuery = z.infer<typeof suspensionsQuerySchema>;

export const SUSPENSIONS_PAGE = 100;
export const suspensionsSchema = z.strictObject({
  events: z.array(z.strictObject({ eventId: z.uuid(), companyId: z.uuid(), occurredAt: z.iso.datetime() })),
  /** Con valor, hay más: se pide desde este. */
  next: z.uuid().optional(),
});
export type Suspensions = z.infer<typeof suspensionsSchema>;

/** El Redis Stream donde reservas publica lo suyo. Finanzas quita cada aviso al procesarlo. */
export const RESERVATIONS_STREAM = 'spaceglobal.reservations';
export const REFUND_DUE = 'booking.refund-due';

export const REFUND_REASONS = ['BUSINESS_UNAVAILABLE', 'NOT_CONFIRMABLE'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

export const refundDueSchema = z.strictObject({
  eventId: z.uuid(),
  type: z.literal(REFUND_DUE),
  version: z.literal(1),
  occurredAt: z.iso.datetime(),
  data: z.strictObject({ bookingId: z.uuid(), reason: z.enum(REFUND_REASONS) }),
});
export type RefundDue = z.infer<typeof refundDueSchema>;

/** Lo mismo por la ruta interna, por si el aviso no llegó. El monto no viaja: es el del cobro. */
export const refundRequestSchema = z.strictObject({ bookingId: z.uuid(), reason: z.enum(REFUND_REASONS) });
export type RefundRequest = z.infer<typeof refundRequestSchema>;
export const refundStateSchema = z.strictObject({ status: z.literal('REFUNDED') });
export type RefundState = z.infer<typeof refundStateSchema>;
