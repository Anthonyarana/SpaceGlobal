import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../clock.js';
import { OriginLimitService, windowFor } from './origin-limit.service.js';

describe('ventanas del límite por origen (T043)', () => {
  it('agrupa por ventanas fijas alineadas y calcula cuánto falta para la siguiente', () => {
    const w = windowFor(new Date('2026-12-23T15:41:10.500Z'), 3600);
    expect(w.start.toISOString()).toBe('2026-12-23T15:00:00.000Z');
    expect(w.retryAfterSeconds).toBe(1130); // 18 min 49,5 s, redondeado hacia arriba
  });

  it('ventanas de 15 minutos', () => {
    const w = windowFor(new Date('2026-12-23T15:44:59.000Z'), 900);
    expect(w.start.toISOString()).toBe('2026-12-23T15:30:00.000Z');
    expect(w.retryAfterSeconds).toBe(1);
  });
});

describe('OriginLimitService', () => {
  const setup = (returned: Array<{ cantidad: number }>) => {
    const $queryRaw = vi.fn().mockResolvedValue(returned);
    const service = new OriginLimitService(
      { $queryRaw } as never,
      { origin: (ip: string) => Buffer.alloc(32, ip.length) } as never,
      new FixedClock(new Date('2026-12-23T15:41:10.500Z')),
      {
        originLimits: {
          registration: { max: 10, windowSeconds: 3600 },
          failedLogin: { max: 20, windowSeconds: 900 },
        },
      },
    );
    return { service, $queryRaw };
  };

  it('permite mientras la suma atómica devuelve una fila', async () => {
    const { service } = setup([{ cantidad: 3 }]);
    await expect(service.consume('REGISTRO', '192.0.2.1')).resolves.toEqual({ allowed: true });
  });

  it('niega e informa la espera cuando la ventana está llena (la consulta no devuelve filas)', async () => {
    const { service } = setup([]);
    await expect(service.consume('REGISTRO', '192.0.2.1')).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1130,
    });
  });
});
