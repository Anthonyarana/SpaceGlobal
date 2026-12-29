// R4 fase 2: lo que reservas responde al catálogo sobre un periodo (internal-api.yaml) y los ajustes del negocio
// (reservations-api.yaml).
import { z } from 'zod';
import { DAY_MINUTES, minutesBetween } from './local.js';
import { localDateTimeSchema, SLOT_MINUTES } from './schedule.js';

export const NOTICE_HOURS_MIN = 2;
export const NOTICE_HOURS_MAX = 168;
export const NOTICE_HOURS_DEFAULT = 24;
export const GAP_MINUTES = [0, 30, 60, 90, 120] as const;
export const BOOKING_DAYS_MAX = 90;
export const AVAILABILITY_RESOURCES_MAX = 100;

export const bookingSettingsInputSchema = z.strictObject({
  noticeHours: z.int().min(NOTICE_HOURS_MIN).max(NOTICE_HOURS_MAX),
  gapMinutes: z
    .int()
    .min(0)
    .max(120)
    .multipleOf(SLOT_MINUTES),
  version: z.int().min(0),
});
export type BookingSettings = z.infer<typeof bookingSettingsInputSchema>;
export const bookingSettingsSchema = bookingSettingsInputSchema;

/** De más de dos días no se hace la cuenta: serían demasiadas medias horas. */
export const AVAILABILITY_MINUTES_MAX = 2 * DAY_MINUTES;
export const isPeriod = (from: string, to: string) => {
  const minutes = minutesBetween(from, to);
  return minutes > 0 && minutes <= AVAILABILITY_MINUTES_MAX;
};

export const availabilityQuerySchema = z
  .strictObject({
    resources: z
      .array(z.strictObject({ resourceId: z.uuid(), companyId: z.uuid(), timeZone: z.string().min(1).max(64) }))
      .min(1)
      .max(AVAILABILITY_RESOURCES_MAX),
    from: localDateTimeSchema,
    to: localDateTimeSchema,
  })
  .refine((query) => isPeriod(query.from, query.to), { path: ['to'], message: 'PERIOD' });
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

/** Por qué no se puede usar esa media hora en todo el recurso. */
export const SLOT_REASONS = ['TOO_SOON', 'TOO_FAR', 'BLOCKED'] as const;
export type SlotReason = (typeof SLOT_REASONS)[number];

export const availabilitySchema = z.strictObject({
  resources: z.array(
    z.strictObject({
      resourceId: z.uuid(),
      /** Solo las medias horas dentro del horario de atención. */
      slots: z.array(z.strictObject({ start: z.string(), reason: z.enum(SLOT_REASONS).optional() })),
      /** Unidades ocupadas y en qué periodo, en hora del lugar. */
      busy: z.array(z.strictObject({ from: z.string(), to: z.string(), unitIds: z.array(z.uuid()) })),
    }),
  ),
});
export type Availability = z.infer<typeof availabilitySchema>;
