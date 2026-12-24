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

  it('permite mientras la suma atómica devuelve una fila, e indica la ventana en que contó', async () => {
    const { service } = setup([{ cantidad: 3 }]);
    const decision = await service.consume('REGISTRO', '192.0.2.1');
    expect(decision).toMatchObject({
      allowed: true,
      slot: { action: 'REGISTRO', windowStart: new Date('2026-12-23T15:00:00.000Z') },
    });
  });

  it('devuelve un intento en la misma ventana y origen en que se contó (T062)', async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const service = new OriginLimitService(
      { $executeRaw } as never,
      { origin: () => Buffer.alloc(32) } as never,
      new FixedClock(new Date('2026-12-23T16:10:00.000Z')),
      { originLimits: { registration: { max: 10, windowSeconds: 3600 }, failedLogin: { max: 20, windowSeconds: 900 } } },
    );
    const slot = { action: 'ACCESO_FALLIDO', originHash: new Uint8Array(32), windowStart: new Date('2026-12-23T15:45:00.000Z') } as const;
    await service.refund(slot);
    // La ventana es la del intento, aunque el reloj ya esté en otra.
    const values = ($executeRaw.mock.calls[0] as unknown[]).slice(1);
    // Los mismos valores para borrar la fila (si era el único intento) o restar uno.
    expect(values).toEqual([slot.originHash, 'ACCESO_FALLIDO', slot.windowStart, slot.originHash, 'ACCESO_FALLIDO', slot.windowStart]);
  });

  it('niega e informa la espera cuando la ventana está llena (la consulta no devuelve filas)', async () => {
    const { service } = setup([]);
    await expect(service.consume('REGISTRO', '192.0.2.1')).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1130,
    });
  });
});
