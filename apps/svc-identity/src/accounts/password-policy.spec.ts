import { describe, expect, it } from 'vitest';
import { COMMON_PASSWORDS } from './common-passwords.data.js';
import { checkPassword, normalizeForComparison } from './password-policy.js';

describe('política de contraseñas (T040; FR-003, FR-004)', () => {
  it('la lista local tiene al menos 3000 contraseñas comunes de 12 o más caracteres (research.md §4)', () => {
    expect(COMMON_PASSWORDS.length).toBeGreaterThanOrEqual(3000);
    expect(COMMON_PASSWORDS.every((p) => [...p].length >= 12)).toBe(true);
    expect(new Set(COMMON_PASSWORDS).size).toBe(COMMON_PASSWORDS.length);
  });

  it('acepta frases largas sin exigir mayúsculas, números ni símbolos', () => {
    expect(checkPassword('caballo correcto batería grapa')).toEqual([]);
    expect(checkPassword('  ñandú 🏖️ en la playa  ')).toEqual([]);
  });

  it('mide en caracteres: 12 como mínimo y 128 como máximo', () => {
    expect(checkPassword('abcdefghijk')).toEqual(['PASSWORD_TOO_SHORT']);
    expect(checkPassword('😀'.repeat(12))).toEqual([]);
    expect(checkPassword('x'.repeat(129))).toEqual(['PASSWORD_TOO_LONG']);
  });

  it.each(['qwerty123456', 'QWERTY123456', '1qaz2wsx3edc', 'Qwerty123456'])('rechaza la contraseña común %s', (pw) => {
    expect(checkPassword(pw)).toEqual(['PASSWORD_TOO_COMMON']);
  });

  it.each([
    'spaceglobal123',
    'Mi SpaceGlobal querido',
    'space-global-2026!!',
    'sp4c3gl0b4l clave',
    'S P A C E G L O B A L 360',
    '$pac3 6lobal mía',
  ])('rechaza "%s" porque contiene el nombre de la plataforma', (pw) => {
    expect(checkPassword(pw)).toEqual(['PASSWORD_CONTAINS_PLATFORM_NAME']);
  });

  it('no confunde palabras parecidas con el nombre de la plataforma', () => {
    expect(checkPassword('el espacio global del barrio')).toEqual([]);
    expect(checkPassword('global space station 2026')).toEqual([]);
  });

  it('normaliza sustituciones típicas solo para comparar, nunca para guardar', () => {
    expect(normalizeForComparison('Sp4c3-Gl0b@l')).toBe('spaceglobal');
    expect(normalizeForComparison('Ñandú Pérez')).toBe('nandu perez'.replace(' ', ''));
  });
});
