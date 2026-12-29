// R4 T507 (FR-005, FR-006): el precio, media hora a media hora, con un solo redondeo.
import { describe, expect, it } from 'vitest';
import { type Discount, discountSchema, priceOf } from './price.js';

// 2027-03-01 es lunes.
const MONDAY = '2027-03-01';
const at = (time: string, date = MONDAY) => `${date}T${time}`;
const off = (percent: number, start: string, hours: number, days = [1, 2, 3, 4, 5, 6, 7]): Discount => ({
  percent,
  days,
  start,
  durationMinutes: hours * 60,
});
const cents = (amount: string) => Math.round(Number(amount) * 100);
const price = (input: Partial<Parameters<typeof priceOf>[0]> & { from: string; to: string }) =>
  priceOf({ price: '10.00', discount: null, units: 1, ...input });

describe('el precio', () => {
  it('sala de $10, 30 % de 14 a 16, de 13 a 15: $17, con su desglose', () => {
    expect(price({ discount: off(30, '14:00', 2), from: at('13:00'), to: at('15:00') })).toEqual({
      total: '17.00',
      breakdown: [
        { hours: 1, discountPercent: 0, amount: '10.00' },
        { hours: 1, discountPercent: 30, amount: '7.00' },
      ],
    });
  });

  it('sin descuento, o fuera de su franja, una sola línea', () => {
    expect(price({ from: at('09:00'), to: at('10:30') })).toEqual({
      total: '15.00',
      breakdown: [{ hours: 1.5, discountPercent: 0, amount: '15.00' }],
    });
    expect(price({ discount: off(30, '14:00', 2), from: at('16:00'), to: at('17:00') }).total).toBe('10.00');
  });

  it('solo en sus días', () => {
    const tuesdays = off(50, '00:00', 24, [2]);
    expect(price({ discount: tuesdays, from: at('10:00'), to: at('11:00') }).total).toBe('10.00');
    expect(price({ discount: tuesdays, from: at('10:00', '2027-03-02'), to: at('11:00', '2027-03-02') }).total).toBe('5.00');
  });

  it('cruce de día: cada media hora cuenta en su día', () => {
    expect(price({ discount: off(50, '00:00', 24, [2]), from: at('23:00'), to: at('01:00', '2027-03-02') }).total).toBe('15.00');
  });

  it('una franja que cruza la medianoche es del día en que empieza, también de domingo a lunes', () => {
    const night = off(50, '22:00', 4, [7]);
    expect(price({ discount: night, from: at('00:00'), to: at('03:00') }).total).toBe('20.00');
    expect(price({ discount: night, from: at('22:00', '2027-02-28'), to: at('02:00') }).total).toBe('20.00');
  });

  it('por cantidad', () => {
    expect(price({ price: '2.00', units: 25, discount: off(10, '14:00', 1), from: at('14:00'), to: at('15:00') })).toEqual({
      total: '45.00',
      breakdown: [{ hours: 1, discountPercent: 10, amount: '45.00' }],
    });
  });

  it('un solo redondeo, al final: tres sillas de $0,05 por media hora son 8 centavos, no 9', () => {
    expect(price({ price: '0.05', units: 3, from: at('09:00'), to: at('09:30') }).total).toBe('0.08');
  });

  it('el desglose siempre suma el total y nunca supera el precio publicado', () => {
    for (const amount of ['0.01', '0.03', '0.05', '7.77', '12.35', '99999999.99']) {
      for (const percent of [5, 33, 50]) {
        for (const units of [1, 3, 100000]) {
          for (const to of ['13:30', '14:30', '16:30', '18:00']) {
            const input = { price: amount, units, discount: off(percent, '14:00', 2), from: at('13:00'), to: at(to) };
            const result = priceOf(input);
            const label = JSON.stringify(input);
            expect(result.breakdown.reduce((sum, l) => sum + cents(l.amount), 0), label).toBe(cents(result.total));
            expect(cents(result.total), label).toBeLessThanOrEqual(cents(priceOf({ ...input, discount: null }).total));
            expect(result.breakdown.every((l) => !l.amount.startsWith('-')), label).toBe(true);
          }
        }
      }
    }
  });
});

describe('el descuento que se admite', () => {
  const ok = (extra: object) => discountSchema.safeParse({ ...off(30, '14:00', 2, [1, 3]), ...extra }).success;
  it('de 5 a 50 %, entero; unos días y una franja de 30 en 30', () => {
    for (const good of [{}, { percent: 5 }, { percent: 50 }]) expect(ok(good), JSON.stringify(good)).toBe(true);
    for (const bad of [
      { percent: 3 },
      { percent: 4 },
      { percent: 51 },
      { percent: 60 },
      { percent: 10.5 },
      { days: [] },
      { days: [0] },
      { days: [8] },
      { days: [1, 1] },
      { start: '14:15' },
      { durationMinutes: 0 },
      { durationMinutes: 45 },
      { durationMinutes: 1470 },
      { extra: 1 },
    ]) {
      expect(ok(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});
