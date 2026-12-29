// R4 fase 4A: guardar un horario 15 minutos (specs/005-reservations/contracts/reservations-api.yaml).
import { z } from 'zod';
import { cancellationSchema, MINIMUM_HOURS_MAX } from '../catalog/offer.js';
import { priceLineSchema } from '../catalog/price.js';
import { minutesBetween } from './local.js';
import { localDateTimeSchema } from './schedule.js';

export const HOLD_MINUTES = 15;
export const COMMISSION_PERCENT = 10;
export const BOOKING_STATUSES = ['HELD', 'EXPIRED', 'CONFIRMED', 'COMPLETED', 'ANNULLED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

const amount = z.string().regex(/^\d{1,16}\.\d{2}$/);

export const bookingInputSchema = z
  .strictObject({
    /** Lo crea el navegador; repetirlo no crea otra reserva. */
    id: z.uuid(),
    offerId: z.uuid(),
    from: localDateTimeSchema,
    to: localDateTimeSchema,
    /** Personas en un espacio; unidades en lo demás. */
    quantity: z.int().min(1).max(100_000),
    /** El total que la persona vio. */
    expectedTotal: amount,
  })
  .refine(
    ({ from, to }) => {
      const minutes = minutesBetween(from, to);
      return minutes > 0 && minutes <= MINIMUM_HOURS_MAX * 60;
    },
    { path: ['to'], message: 'PERIOD' },
  );
export type BookingInput = z.infer<typeof bookingInputSchema>;

export const bookingSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(BOOKING_STATUSES),
  /** Solo mientras está guardada: hasta cuándo, y cuánto falta según el reloj de la base. */
  expiresAt: z.iso.datetime().optional(),
  expiresInSeconds: z.int().min(0).optional(),
  title: z.string(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  timeZone: z.string(),
  quantity: z.int().min(1),
  total: amount,
  currency: z.literal('USD'),
  breakdown: z.array(priceLineSchema),
  cancellation: cancellationSchema,
  conditions: z.string().optional(),
});
export type Booking = z.infer<typeof bookingSchema>;
