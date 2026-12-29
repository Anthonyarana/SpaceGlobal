// R4 (FR-005, FR-006): la única función de precio. La web y los servicios usan esta.
import { z } from 'zod';
import { DAY_MINUTES, halfHoursBetween, isOpen, SLOT_MINUTES } from '../reservations/local.js';

export const DISCOUNT_MIN = 5;
export const DISCOUNT_MAX = 50;

/** Un porcentaje, unos días y una franja. La franja que pasa de la medianoche es del día en que empieza. */
export const discountSchema = z.strictObject({
  percent: z.int().min(DISCOUNT_MIN).max(DISCOUNT_MAX),
  /** 1 es lunes. */
  days: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length),
  start: z.string().regex(/^([01][0-9]|2[0-3]):(00|30)$/),
  durationMinutes: z.int().min(SLOT_MINUTES).max(DAY_MINUTES).multipleOf(SLOT_MINUTES),
});
export type Discount = z.infer<typeof discountSchema>;

export const priceLineSchema = z.strictObject({
  hours: z.number(),
  discountPercent: z.int(),
  amount: z.string(),
});
export type PriceLine = z.infer<typeof priceLineSchema>;

/** Si esa media hora, en hora del lugar, tiene descuento. */
export const isDiscounted = (discount: Discount | null | undefined, local: string) =>
  !!discount &&
  isOpen(
    discount.days.map((day) => ({ day, start: discount.start, durationMinutes: discount.durationMinutes })),
    local,
  );

const amountOf = (cents: bigint) => `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;

/**
 * Media hora a media hora: la mitad del precio por hora, menos el descuento si cae en él, por las unidades. Se suma sin
 * redondear (en doscientosavos de centavo, con enteros) y se redondea al centavo una sola vez. El
 * desglose reparte ese total: la línea sin descuento se redondea y la de descuento es lo que falta.
 */
export function priceOf(input: {
  price: string;
  discount: Discount | null;
  units: number;
  from: string;
  to: string;
}): { total: string; breakdown: PriceLine[] } {
  const hourly = BigInt(Math.round(Number(input.price) * 100));
  const slots = halfHoursBetween(input.from, input.to);
  const reduced = slots.filter((slot) => isDiscounted(input.discount, slot)).length;
  const full = slots.length - reduced;
  const percent = input.discount?.percent ?? 0;
  const units = BigInt(input.units);
  // En 1/200 de centavo.
  const fullSum = hourly * units * 100n * BigInt(full);
  const reducedSum = hourly * units * BigInt(100 - percent) * BigInt(reduced);
  const cents = (sum: bigint) => (sum + 100n) / 200n;
  const total = cents(fullSum + reducedSum);
  const fullAmount = reduced === 0 ? total : cents(fullSum);
  const breakdown: PriceLine[] = [];
  if (full > 0) breakdown.push({ hours: full / 2, discountPercent: 0, amount: amountOf(fullAmount) });
  if (reduced > 0) {
    const amount = amountOf(total - (full > 0 ? fullAmount : 0n));
    breakdown.push({ hours: reduced / 2, discountPercent: percent, amount });
  }
  return { total: amountOf(total), breakdown };
}
