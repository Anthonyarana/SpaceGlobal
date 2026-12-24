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

  const LIMITS = { originLimits: { registration: { max: 10, windowSeconds: 3600 }, failedLogin: { max: 20, windowSeconds: 900 } } };
  const make = (prisma: Record<string, unknown>) =>
    new OriginLimitService(
      prisma as never,
      { origin: () => Buffer.alloc(32) } as never,
      new FixedClock(new Date('2026-12-23T16:10:00.000Z')),
      LIMITS,
    );
  const slotOf = (decision: Awaited<ReturnType<OriginLimitService['consume']>>) => {
    if (!decision.allowed) throw new Error('se esperaba una reserva');
    return decision.slot;
  };

  it('devuelve un intento en la misma ventana y origen en que se contó (T062)', async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const service = make({ $executeRaw });
    const slot = {
      action: 'ACCESO_FALLIDO',
      originHash: new Uint8Array(32),
      windowStart: new Date('2026-12-23T15:45:00.000Z'),
      tracked: false,
      settled: false,
    } as const;
    await service.settle({ ...slot }, { refund: true });
    // La ventana es la del intento, aunque el reloj ya esté en otra. Primero intenta restar uno y lo consigue.
    expect(($executeRaw.mock.calls[0] as unknown[]).slice(1)).toEqual([slot.originHash, 'ACCESO_FALLIDO', slot.windowStart]);
    expect($executeRaw).toHaveBeenCalledTimes(1);
  });

  it('si la fila tenía un solo intento, la borra en lugar de dejarla en cero', async () => {
    const $executeRaw = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    const service = make({ $executeRaw });
    await service.settle(
      { action: 'ACCESO_FALLIDO', originHash: new Uint8Array(32), windowStart: new Date(), tracked: false, settled: false },
      { refund: true },
    );
    expect($executeRaw).toHaveBeenCalledTimes(2);
    expect(($executeRaw.mock.calls[1] as [TemplateStringsArray])[0].join('?')).toContain('DELETE');
  });

  it('resolver dos veces la misma reserva no devuelve dos intentos', async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const service = make({ $executeRaw });
    const slot = { action: 'ACCESO_FALLIDO', originHash: new Uint8Array(32), windowStart: new Date(), tracked: false, settled: false } as const;
    const mutable = { ...slot };
    await service.settle(mutable, { refund: true });
    await service.settle(mutable, { refund: true });
    await service.settle(mutable, { refund: false });
    expect($executeRaw).toHaveBeenCalledTimes(1);
  });

  it('con el cupo lleno y nada en curso, responde enseguida con una sola consulta', async () => {
    const $queryRaw = vi.fn().mockResolvedValue([]);
    const service = make({ $queryRaw });
    const start = performance.now();
    expect((await service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 })).allowed).toBe(false);
    expect(performance.now() - start).toBeLessThan(100);
    expect($queryRaw).toHaveBeenCalledTimes(1);
  });

  it('con accesos en curso, espera sin consultar la base y reintenta una vez cuando se devuelve una reserva', async () => {
    const $queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ cantidad: 20 }]) // el acceso en curso reserva el último hueco
      .mockResolvedValueOnce([]) // el siguiente encuentra el cupo lleno
      .mockResolvedValueOnce([{ cantidad: 20 }]); // tras la devolución, lo consigue
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const service = make({ $queryRaw, $executeRaw });

    const first = slotOf(await service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 }));
    expect(service.inFlightFor('ACCESO_FALLIDO', '192.0.2.1')).toBe(1);
    const waiting = service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 });
    await new Promise((r) => setTimeout(r, 200));
    // Durante la espera no se consulta la base.
    expect($queryRaw).toHaveBeenCalledTimes(2);

    await service.settle(first, { refund: true }); // acceso correcto: se devuelve y despierta al que espera
    expect((await waiting).allowed).toBe(true);
    expect($queryRaw).toHaveBeenCalledTimes(3);
  });

  it('si el último acceso en curso resulta fallido, los que esperan reciben 429 enseguida', async () => {
    const $queryRaw = vi.fn().mockResolvedValueOnce([{ cantidad: 20 }]).mockResolvedValue([]);
    const service = make({ $queryRaw });
    const first = slotOf(await service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 }));
    const waiters = Array.from({ length: 5 }, () => service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 }));
    await new Promise((r) => setTimeout(r, 50));
    const start = performance.now();
    await service.settle(first, { refund: false }); // fallido: el intento cuenta y no queda nada en curso
    const results = await Promise.all(waiters);
    expect(results.every((r) => !r.allowed)).toBe(true);
    expect(performance.now() - start).toBeLessThan(200);
    expect(service.inFlightFor('ACCESO_FALLIDO', '192.0.2.1')).toBe(0);
  });

  it('con espera se rinde al agotar el tiempo, y sin espera (registro) no reintenta ni queda en curso', async () => {
    const $queryRaw = vi.fn().mockResolvedValueOnce([{ cantidad: 20 }]).mockResolvedValue([]);
    const service = make({ $queryRaw });
    slotOf(await service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 2000 })); // queda en curso, sin resolver
    const start = performance.now();
    expect((await service.consume('ACCESO_FALLIDO', '192.0.2.1', { waitMs: 300 })).allowed).toBe(false);
    const waited = performance.now() - start;
    expect(waited).toBeGreaterThanOrEqual(280);
    expect(waited).toBeLessThan(1000);

    $queryRaw.mockClear();
    expect((await service.consume('REGISTRO', '192.0.2.1')).allowed).toBe(false);
    expect($queryRaw).toHaveBeenCalledTimes(1);
    expect(service.inFlightFor('REGISTRO', '192.0.2.1')).toBe(0);
  });

  it('niega e informa la espera cuando la ventana está llena (la consulta no devuelve filas)', async () => {
    const { service } = setup([]);
    await expect(service.consume('REGISTRO', '192.0.2.1')).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1130,
    });
  });
});
