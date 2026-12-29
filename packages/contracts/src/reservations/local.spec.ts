// R4 T507 y T508: cuentas con la hora del reloj del lugar.
import { describe, expect, it } from 'vitest';
import { addMinutes, halfHoursBetween, isOpen, weekMinute } from './local.js';

describe('la hora del reloj del lugar', () => {
  it('suma minutos cruzando día, mes y año', () => {
    expect(addMinutes('2027-12-31T23:30', 30)).toBe('2028-01-01T00:00');
    expect(addMinutes('2027-03-01T00:00', -30)).toBe('2027-02-28T23:30');
  });
  it('parte un periodo en medias horas', () => {
    expect(halfHoursBetween('2027-03-01T23:00', '2027-03-02T00:30')).toEqual([
      '2027-03-01T23:00',
      '2027-03-01T23:30',
      '2027-03-02T00:00',
    ]);
    expect(halfHoursBetween('2027-03-01T10:00', '2027-03-01T10:00')).toEqual([]);
  });
  it('el lunes a las 00:00 es el minuto 0 de la semana', () => {
    expect(weekMinute('2027-03-01T00:00')).toBe(0);
    expect(weekMinute('2027-03-07T23:30')).toBe(7 * 1440 - 30);
  });
  it('dentro del horario, también cuando el tramo viene del día o la semana anterior', () => {
    const ranges = [{ day: 7, start: '18:00', durationMinutes: 480 }];
    expect(isOpen(ranges, '2027-03-01T01:30')).toBe(true);
    expect(isOpen(ranges, '2027-03-01T02:00')).toBe(false);
    expect(isOpen(ranges, '2027-03-07T17:30')).toBe(false);
    expect(isOpen(ranges, '2027-03-07T18:00')).toBe(true);
  });
});
