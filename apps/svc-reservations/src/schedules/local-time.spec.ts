// R3 T431: entre la hora del lugar y el instante (FR-011).
import { describe, expect, it } from 'vitest';
import { toInstant, toLocal } from './local-time.js';

describe('hora del lugar', () => {
  it.each([
    ['America/Guayaquil', '2027-03-06T18:00', '2027-03-06T23:00:00.000Z'],
    ['Pacific/Galapagos', '2027-03-06T18:00', '2027-03-07T00:00:00.000Z'],
    // Con horario de verano, a cada lado del cambio.
    ['Europe/Madrid', '2027-01-15T12:00', '2027-01-15T11:00:00.000Z'],
    ['Europe/Madrid', '2027-07-15T12:00', '2027-07-15T10:00:00.000Z'],
  ])('%s %s', (zone, local, instant) => {
    expect(toInstant(local, zone).toISOString()).toBe(instant);
    expect(toLocal(new Date(instant), zone)).toBe(local);
  });
});
