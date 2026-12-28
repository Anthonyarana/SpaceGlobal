// R3 T431: el horario semanal es una semana circular (FR-011, FR-012).
import { describe, expect, it } from 'vitest';
import {
  blockInputSchema,
  endOf,
  longestStretch,
  normalizeRanges,
  type ScheduleRange,
  scheduleRangeSchema,
} from './schedule.js';

const range = (day: number, start: string, hours: number): ScheduleRange => ({
  day,
  start,
  durationMinutes: hours * 60,
});

describe('en qué día termina un tramo', () => {
  it('el sábado de 18:00, 8 horas, termina el domingo a las 02:00', () => {
    expect(endOf(range(6, '18:00', 8))).toEqual({ day: 7, time: '02:00' });
  });
  it('el domingo por la noche sigue el lunes', () => {
    expect(endOf(range(7, '22:00', 4))).toEqual({ day: 1, time: '02:00' });
  });
  it('a medianoche exacta es el día siguiente a las 00:00', () => {
    expect(endOf(range(1, '18:00', 6))).toEqual({ day: 2, time: '00:00' });
  });
});

describe('normalizar', () => {
  it('ordena y deja como están los que no se cruzan, aunque se toquen', () => {
    const ranges = [range(3, '12:00', 2), range(1, '12:00', 3), range(1, '09:00', 3)];
    expect(normalizeRanges(ranges)).toEqual([range(1, '09:00', 3), range(1, '12:00', 3), range(3, '12:00', 2)]);
  });
  it('une los que se cruzan, también después de la medianoche', () => {
    expect(normalizeRanges([range(6, '18:00', 8), range(7, '01:00', 3)])).toEqual([range(6, '18:00', 10)]);
  });
  it('une el domingo que se cruza con el lunes', () => {
    expect(normalizeRanges([range(1, '00:00', 3), range(7, '22:00', 4)])).toEqual([range(7, '22:00', 5)]);
  });
  it('un resultado de más de 24 horas se parte en tramos seguidos', () => {
    expect(normalizeRanges([range(6, '00:00', 24), range(6, '18:00', 12)])).toEqual([
      range(6, '00:00', 24),
      range(7, '00:00', 6),
    ]);
  });
  it('si se cruzan alrededor de toda la semana, queda abierto siempre', () => {
    const all = [1, 2, 3, 4, 5, 6, 7].map((day) => range(day, '12:00', 24));
    all.push(range(1, '00:00', 24), range(3, '00:00', 24), range(5, '00:00', 24));
    all.push(range(2, '00:00', 24), range(4, '00:00', 24), range(6, '00:00', 24), range(7, '00:00', 24));
    expect(normalizeRanges(all)).toEqual([1, 2, 3, 4, 5, 6, 7].map((day) => range(day, '00:00', 24)));
  });
  it('guardar otra vez el resultado no lo cambia', () => {
    const once = normalizeRanges([range(7, '20:00', 24), range(1, '10:00', 14)]);
    expect(normalizeRanges(once)).toEqual(once);
  });
});

describe('el mayor tiempo seguido, para el mínimo de horas', () => {
  it('sin horario es cero', () => expect(longestStretch([])).toBe(0));
  it('junta los seguidos, también entre domingo y lunes', () => {
    expect(longestStretch([range(7, '20:00', 4), range(1, '00:00', 3)])).toBe(7 * 60);
  });
  it('siete tramos de 24 horas son abierto siempre (10080)', () => {
    expect(longestStretch([1, 2, 3, 4, 5, 6, 7].map((day) => range(day, '00:00', 24)))).toBe(10080);
  });
});

describe('lo que se admite', () => {
  it('solo de 30 en 30 minutos, de 30 minutos a 24 horas', () => {
    const ok = (extra: object) => scheduleRangeSchema.safeParse({ ...range(1, '09:00', 1), ...extra }).success;
    expect(ok({})).toBe(true);
    for (const bad of [
      { day: 0 },
      { day: 8 },
      { start: '09:15' },
      { start: '24:00' },
      { durationMinutes: 0 },
      { durationMinutes: 45 },
      { durationMinutes: 1470 },
    ]) {
      expect(ok(bad), JSON.stringify(bad)).toBe(false);
    }
  });
  it('un bloqueo se escribe en hora del lugar, sin zona y con fechas que existen', () => {
    const id = '0193f3a8-6b5e-7cc2-9a65-000000000001';
    const ok = (from: string) =>
      blockInputSchema.safeParse({ id, from, to: '2027-03-02T10:00', type: 'MAINTENANCE' }).success;
    expect(ok('2027-03-01T09:30')).toBe(true);
    for (const bad of ['2027-02-30T09:00', '2027-03-01T09:15', '2027-03-01T09:00Z', '1999-03-01T09:00']) {
      expect(ok(bad), bad).toBe(false);
    }
  });
});
