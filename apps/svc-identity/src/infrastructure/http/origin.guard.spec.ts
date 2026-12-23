import { describe, expect, it } from 'vitest';
import { isOriginAllowed } from './origin.guard.js';

const allowed = ['https://localhost'];

describe('isOriginAllowed (T026)', () => {
  it.each(['GET', 'HEAD', 'OPTIONS', 'get'])('no comprueba %s', (method) => {
    expect(isOriginAllowed(method, undefined, allowed)).toBe(true);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('%s exige un origen permitido', (method) => {
    expect(isOriginAllowed(method, 'https://localhost', allowed)).toBe(true);
    expect(isOriginAllowed(method, undefined, allowed)).toBe(false);
    expect(isOriginAllowed(method, 'null', allowed)).toBe(false);
    expect(isOriginAllowed(method, 'https://evil.example', allowed)).toBe(false);
  });

  it('no acepta variantes engañosas', () => {
    for (const origin of [
      'http://localhost',
      'https://localhost:8443',
      'https://localhost.evil.example',
      'https://localhost/',
      'https://user@localhost',
      'nada',
    ]) {
      expect(isOriginAllowed('POST', origin, allowed), origin).toBe(false);
    }
  });
});
