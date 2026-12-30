// R3 fase 6: horario semanal y bloqueos (FR-010 a FR-012). Contrato: specs/004-catalog/contracts/reservations-api.yaml.
// La web usa las mismas reglas que el servidor. Las horas son las del reloj del lugar: aquí no hay zonas horarias.
import { z } from 'zod';
import { QUANTITY_MAX } from '../catalog/resource.js';
import { DAY_MINUTES, minutesOf, SLOT_MINUTES, WEEK_MINUTES } from './local.js';

export { DAY_MINUTES, minutesOf, SLOT_MINUTES, WEEK_MINUTES };
export const RANGES_MAX = 50;
/** Bloqueos sin terminar de un recurso, a la vez. */
export const BLOCKS_MAX = 200;

export const ReservationProblemCode = {
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  COMPANY_NOT_VERIFIED: 'COMPANY_NOT_VERIFIED',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  /** El mínimo de horas de la oferta publicada ya no cabría. */
  MINIMUM_DOES_NOT_FIT: 'MINIMUM_DOES_NOT_FIT',
  END_BEFORE_START: 'END_BEFORE_START',
  BLOCK_IN_THE_PAST: 'BLOCK_IN_THE_PAST',
  UNIT_NOT_IN_RESOURCE: 'UNIT_NOT_IN_RESOURCE',
  BLOCK_LIMIT: 'BLOCK_LIMIT',
  /** El id ya se usó para un bloqueo distinto. */
  BLOCK_MISMATCH: 'BLOCK_MISMATCH',
  /** R4: ya hay una reserva o un horario guardado ahí. */
  BOOKED: 'BOOKED',
  /** R4: 503. No se pudo preguntar a reservas, así que el cambio no se hizo. */
  CHANGE_UNCHECKED: 'CHANGE_UNCHECKED',
  /** Entre servicios: hay otro cambio en curso, o ya pasó uno. Se vuelve a leer y a pedir. */
  CHANGE_BUSY: 'CHANGE_BUSY',
  // Guardar un horario.
  INTERNAL_ACCOUNT: 'INTERNAL_ACCOUNT',
  OWN_COMPANY: 'OWN_COMPANY',
  COMPANY_SUSPENDED: 'COMPANY_SUSPENDED',
  NOT_AUTHORIZED_FOR_COMPANY: 'NOT_AUTHORIZED_FOR_COMPANY',
  PUBLIC_NAME_REQUIRED: 'PUBLIC_NAME_REQUIRED',
  TAKEN: 'TAKEN',
  PRICE_CHANGED: 'PRICE_CHANGED',
  BOOKING_MISMATCH: 'BOOKING_MISMATCH',
  NOT_BOOKABLE: 'NOT_BOOKABLE',
  // Pagar (R4 6A).
  /** 402: sigue guardada y se puede intentar otra vez. */
  PAYMENT_REJECTED: 'PAYMENT_REJECTED',
  /** Ya van 10 rechazados: ese guardado no admite más (FR-013). */
  PAYMENT_LIMIT: 'PAYMENT_LIMIT',
  /** Hay un pago del que aún no se sabe cómo quedó. */
  PAYMENT_IN_PROGRESS: 'PAYMENT_IN_PROGRESS',
  /** El horario venció o se soltó antes de cobrar. */
  EXPIRED: 'EXPIRED',
  /** Ya guardó 10 veces en una hora. */
  HOLD_LIMIT: 'HOLD_LIMIT',
  OUT_OF_SCHEDULE: 'OUT_OF_SCHEDULE',
  TOO_SOON: 'TOO_SOON',
  TOO_FAR: 'TOO_FAR',
  BELOW_MINIMUM: 'BELOW_MINIMUM',
  OVER_CAPACITY: 'OVER_CAPACITY',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
} as const;

const TIME = /^([01][0-9]|2[0-3]):(00|30)$/;

export const scheduleRangeSchema = z.strictObject({
  /** 1 es lunes. */
  day: z.int().min(1).max(7),
  start: z.string().regex(TIME),
  durationMinutes: z.int().min(SLOT_MINUTES).max(DAY_MINUTES).multipleOf(SLOT_MINUTES),
});
export type ScheduleRange = z.infer<typeof scheduleRangeSchema>;

export const scheduleInputSchema = z.strictObject({
  ranges: z.array(scheduleRangeSchema).max(RANGES_MAX),
  version: z.int().min(0),
});
export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

export const scheduleSchema = z.strictObject({
  timeZone: z.string(),
  ranges: z.array(scheduleRangeSchema),
  version: z.int().min(0),
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const timeOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Minuto de la semana en que empieza: 0 es el lunes a las 00:00. */
const startOf = (r: ScheduleRange) => (r.day - 1) * DAY_MINUTES + minutesOf(r.start);
const rangeAt = (minute: number, durationMinutes: number): ScheduleRange => {
  const m = ((minute % WEEK_MINUTES) + WEEK_MINUTES) % WEEK_MINUTES;
  return { day: Math.floor(m / DAY_MINUTES) + 1, start: timeOf(m % DAY_MINUTES), durationMinutes };
};

/** Día y hora en que termina. */
export function endOf(range: ScheduleRange): { day: number; time: string } {
  const end = rangeAt(startOf(range) + range.durationMinutes, 0);
  return { day: end.day, time: end.start };
}

interface Span {
  start: number;
  length: number;
}

/**
 * Une en una semana circular. Se empieza a contar desde un minuto que ningún tramo cruza; si todos los comienzos
 * quedan dentro de otro tramo, no hay por dónde cortar: toda la semana está cubierta. `touching` une también los que
 * solo se tocan.
 */
function merge(ranges: readonly ScheduleRange[], touching: boolean): Span[] | 'always' {
  const spans = ranges.map((r) => ({ start: startOf(r), length: r.durationMinutes }));
  const offset = (from: number, to: number) => (to - from + WEEK_MINUTES) % WEEK_MINUTES;
  const inside = (minute: number, s: Span) => {
    const o = offset(s.start, minute);
    return o > 0 && (touching ? o <= s.length : o < s.length);
  };
  const cut = spans.find((c) => !spans.some((s) => inside(c.start, s)))?.start;
  if (cut === undefined) return spans.length === 0 ? [] : 'always';
  const sorted = spans
    .map((s) => ({ start: offset(cut, s.start), length: s.length }))
    .sort((a, b) => a.start - b.start || a.length - b.length);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    const joins = last && (touching ? span.start <= last.start + last.length : span.start < last.start + last.length);
    if (joins) last.length = Math.max(last.length, span.start + span.length - last.start);
    else merged.push({ ...span });
  }
  return merged.map((s) => ({ start: (s.start + cut) % WEEK_MINUTES, length: s.length }));
}

/** Los tramos que se cruzan se unen; lo que pase de 24 horas se parte en tramos seguidos. De lunes a domingo. */
export function normalizeRanges(ranges: readonly ScheduleRange[]): ScheduleRange[] {
  const merged = merge(ranges, false);
  if (merged === 'always') return [0, 1, 2, 3, 4, 5, 6].map((d) => rangeAt(d * DAY_MINUTES, DAY_MINUTES));
  const result: ScheduleRange[] = [];
  for (const { start, length } of merged) {
    for (let done = 0; done < length; done += DAY_MINUTES) {
      result.push(rangeAt(start + done, Math.min(DAY_MINUTES, length - done)));
    }
  }
  return result.sort((a, b) => startOf(a) - startOf(b));
}

/** El mayor tiempo seguido que se puede alquilar, en minutos. 10080 es abierto siempre. */
export function longestStretch(ranges: readonly ScheduleRange[]): number {
  const merged = merge(ranges, true);
  if (merged === 'always') return WEEK_MINUTES;
  return Math.min(WEEK_MINUTES, Math.max(0, ...merged.map((s) => s.length)));
}

/** Con BOOKED: lo reservado que estorba, en hora del lugar. Sin datos de quien reservó (eso es de la fase 8). */
export const blockingSchema = z.strictObject({
  bookings: z.array(z.strictObject({ id: z.uuid(), from: z.string(), to: z.string(), quantity: z.int().min(1) })),
  /** Cuántas son en total: la lista trae las primeras. */
  total: z.int().min(1),
});
export type Blocking = z.infer<typeof blockingSchema>;
export const BLOCKING_LIST_MAX = 50;

/** Fecha y hora del reloj del lugar, sin zona: "2027-03-01T09:30". */
const LOCAL = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):(00|30)$/;
export const localDateTimeSchema = z.string().refine((v) => {
  if (!LOCAL.test(v)) return false;
  // 30 de febrero no existe.
  const date = new Date(`${v}:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v.slice(0, 10));
});

export const BLOCK_TYPES = ['MAINTENANCE', 'INTERNAL_USE', 'OTHER'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const blockInputSchema = z.strictObject({
  /** Lo crea el navegador: repetir el envío no crea otro. */
  id: z.uuid(),
  from: localDateTimeSchema,
  to: localDateTimeSchema,
  type: z.enum(BLOCK_TYPES),
  /** Vacío es todo el recurso. */
  unitIds: z.array(z.uuid()).max(QUANTITY_MAX).default([]),
});
export type BlockInput = z.infer<typeof blockInputSchema>;

export const blockSchema = z.strictObject({
  id: z.uuid(),
  from: z.string(),
  to: z.string(),
  type: z.enum(BLOCK_TYPES),
  /** Cuántas unidades; 0 es todo el recurso. Los ids no se envían: 200 bloqueos de 1000 unidades serían 8 MB. */
  unitCount: z.int().min(0),
});
export type Block = z.infer<typeof blockSchema>;
export const blockListSchema = z.strictObject({ timeZone: z.string(), items: z.array(blockSchema) });
export type BlockList = z.infer<typeof blockListSchema>;
