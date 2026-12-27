// R3 T413: iniciales cuando no hay logo, y en la cuenta (FR-034).
import { describe, expect, it } from 'vitest';
import { initialsOf } from './initials';

describe('iniciales', () => {
  it.each([
    ['Salones del Río', 'SR'],
    ['María de los Ángeles', 'MÁ'],
    ['La Y', 'LY'],
    ['ana pérez', 'AP'],
    ['Ñandú', 'Ñ'],
    ['  «Eventos»  &  Más ', 'EM'],
    ['24 Horas', '2H'],
    ['', ''],
  ])('de %j son %j', (name, expected) => {
    expect(initialsOf(name)).toBe(expected);
  });
});
