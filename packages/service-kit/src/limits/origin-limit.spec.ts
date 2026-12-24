// Copia de apps/svc-identity/src/infrastructure/http/origin-limit.spec.ts (R1 T043, T062 y T081), para que el
// paquete se pruebe solo (R2 T110). La subclase de abajo reproduce la configuración de svc-identity; el resto del
// archivo es igual al original. Al final, pruebas propias del paquete (tabla de cada servicio).
import { describe, expect, it, vi } from 'vitest';
import type { OriginFingerprinter } from '../crypto/personal-data-cipher.js';
import { FixedClock, type Clock } from '../time/clock.js';
import {
  OriginLimitService as ServiceOriginLimitService,
  type OriginLimitRule,
  type RawSqlClient,
  windowFor,
} from './origin-limit.service.js';

type Action = 'REGISTRO' | 'ACCESO_FALLIDO';

/** Igual que la subclase de svc-identity: esquema "identidad" y reglas tomadas de la configuración. */
class OriginLimitService extends ServiceOriginLimitService<Action> {
  constructor(
    db: RawSqlClient,
    fingerprinter: OriginFingerprinter,
    clock: Clock,
    config: { originLimits: { registration: OriginLimitRule; failedLogin: OriginLimitRule } },
  ) {
    super(db, fingerprinter, clock, {
      schema: 'identidad',
      rules: { REGISTRO: config.originLimits.registration, ACCESO_FALLIDO: config.originLimits.failedLogin },
    });
  }
}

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
      { origin: (ip: string) => Buffer.alloc(32, ip.length) },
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
      { origin: () => Buffer.alloc(32) },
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

  describe('devolución mientras otra petición espera a la base (T081)', () => {
    /** Respuesta de la base que se entrega cuando la prueba lo decide. */
    const deferred = <T>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };
    const IP = '192.0.2.1';
    const WAIT = { waitMs: 2000 };

    it('si la última reserva en curso se devuelve durante la consulta, no da 429 ni marca la ventana llena', async () => {
      const pending = deferred<Array<{ cantidad: number }>>();
      const $queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ cantidad: 20 }]) // A reserva el último hueco
        .mockReturnValueOnce(pending.promise) // B: la base todavía cuenta la reserva de A
        .mockResolvedValue([{ cantidad: 20 }]); // con el hueco devuelto, la base lo concede
      const $executeRaw = vi.fn().mockResolvedValue(1);
      const service = make({ $queryRaw, $executeRaw });

      const a = slotOf(await service.consume('ACCESO_FALLIDO', IP, WAIT));
      const b = service.consume('ACCESO_FALLIDO', IP, WAIT);
      await vi.waitFor(() => expect($queryRaw).toHaveBeenCalledTimes(2));

      await service.settle(a, { refund: true }); // A era correcto: devuelve su reserva; ya no queda nada en curso
      pending.resolve([]); // la respuesta de B llega después: "lleno"

      const decision = await b;
      expect(decision.allowed).toBe(true); // vuelve a preguntar a la base y obtiene el hueco devuelto
      expect($queryRaw).toHaveBeenCalledTimes(3);
      expect(service.inFlightFor('ACCESO_FALLIDO', IP)).toBe(1);

      // La ventana no quedó marcada como llena: la siguiente petición consulta la base.
      $queryRaw.mockResolvedValueOnce([]);
      await service.consume('ACCESO_FALLIDO', IP, { waitMs: 0 });
      expect($queryRaw).toHaveBeenCalledTimes(4);
    });

    it('si la última reserva en curso resulta fallida durante la consulta, sí da 429 y no vuelve a consultar', async () => {
      const pending = deferred<Array<{ cantidad: number }>>();
      const $queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ cantidad: 20 }])
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue([]);
      const service = make({ $queryRaw });

      const a = slotOf(await service.consume('ACCESO_FALLIDO', IP, WAIT));
      const b = service.consume('ACCESO_FALLIDO', IP, WAIT);
      await vi.waitFor(() => expect($queryRaw).toHaveBeenCalledTimes(2));

      await service.settle(a, { refund: false }); // fallido: el intento cuenta, no se libera nada
      pending.resolve([]);

      expect((await b).allowed).toBe(false);
      expect($queryRaw).toHaveBeenCalledTimes(2); // no reintenta: no se devolvió ningún hueco
      // La ventana sí está llena de verdad: las siguientes peticiones no consultan la base.
      for (let i = 0; i < 5; i += 1) expect((await service.consume('ACCESO_FALLIDO', IP, WAIT)).allowed).toBe(false);
      expect($queryRaw).toHaveBeenCalledTimes(2);
    });

    it('un origen bloqueado de verdad consulta la base una sola vez, aunque lleguen muchas peticiones', async () => {
      const $queryRaw = vi.fn().mockResolvedValue([]);
      const service = make({ $queryRaw });
      const results = await Promise.all(Array.from({ length: 20 }, () => service.consume('ACCESO_FALLIDO', IP, WAIT)));
      expect(results.every((r) => !r.allowed)).toBe(true);
      for (let i = 0; i < 20; i += 1) expect((await service.consume('ACCESO_FALLIDO', IP, WAIT)).allowed).toBe(false);
      // Las 20 simultáneas llegan antes de conocer el resultado; después, ninguna más va a la base.
      expect($queryRaw).toHaveBeenCalledTimes(20);
    });

    it('la devolución de otro origen no hace reintentar', async () => {
      const pending = deferred<Array<{ cantidad: number }>>();
      const $queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ cantidad: 20 }]) // otro origen reserva
        .mockReturnValueOnce(pending.promise) // B, de este origen
        .mockResolvedValue([]);
      const $executeRaw = vi.fn().mockResolvedValue(1);
      const service = new OriginLimitService(
        { $queryRaw, $executeRaw } as never,
        { origin: (ip: string) => Buffer.alloc(32, ip.length) },
        new FixedClock(new Date('2026-12-23T16:10:00.000Z')),
        LIMITS,
      );
      const other = slotOf(await service.consume('ACCESO_FALLIDO', '198.51.100.20', WAIT));
      const b = service.consume('ACCESO_FALLIDO', IP, WAIT);
      await vi.waitFor(() => expect($queryRaw).toHaveBeenCalledTimes(2));
      await service.settle(other, { refund: true });
      pending.resolve([]);
      expect((await b).allowed).toBe(false);
      expect($queryRaw).toHaveBeenCalledTimes(2);
    });
  });
});

describe('tabla de cada servicio (R2 T109)', () => {
  const clock = new FixedClock(new Date('2026-12-23T16:10:00.000Z'));
  const fingerprinter = { origin: () => Buffer.alloc(32) };
  const rules = { VER_INVITACION: { max: 30, windowSeconds: 900 } };
  const sqlOf = (call: unknown[]) => (call[0] as TemplateStringsArray).join('?');

  it('con el esquema "identidad", las sentencias son exactamente las de R1', async () => {
    const $queryRaw = vi.fn().mockResolvedValueOnce([{ cantidad: 1 }]).mockResolvedValue([{ uno: 1 }]);
    const $executeRaw = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(0).mockResolvedValue(1);
    const service = new ServiceOriginLimitService<'REGISTRO'>({ $queryRaw, $executeRaw }, fingerprinter, clock, {
      schema: 'identidad',
      rules: { REGISTRO: { max: 10, windowSeconds: 3600 } },
    });
    const decision = await service.consume('REGISTRO', '192.0.2.1');
    if (!decision.allowed) throw new Error('se esperaba una reserva');
    await service.settle(decision.slot, { refund: true });

    // Texto de las sentencias de R1 (apps/svc-identity, T043 y T062), con "?" en lugar de cada valor.
    expect(sqlOf($queryRaw.mock.calls[0] as unknown[])).toBe(`
      INSERT INTO "identidad"."limite_origen" ("origen_hash", "accion", "ventana_inicio", "cantidad")
      VALUES (?, ?, ?, 1)
      ON CONFLICT ("origen_hash", "accion", "ventana_inicio")
        DO UPDATE SET "cantidad" = "limite_origen"."cantidad" + 1
        WHERE "limite_origen"."cantidad" < ?
      RETURNING "cantidad"`);
    expect(($queryRaw.mock.calls[0] as unknown[]).slice(1)).toEqual([
      new Uint8Array(32),
      'REGISTRO',
      new Date('2026-12-23T16:00:00.000Z'),
      10,
    ]);
    expect(sqlOf($executeRaw.mock.calls[0] as unknown[])).toBe(`
        UPDATE "identidad"."limite_origen"
        SET "cantidad" = "cantidad" - 1
        WHERE "origen_hash" = ?
          AND "accion" = ?
          AND "ventana_inicio" = ?
          AND "cantidad" > 1`);
    expect(sqlOf($executeRaw.mock.calls[1] as unknown[])).toBe(`
        DELETE FROM "identidad"."limite_origen"
        WHERE "origen_hash" = ?
          AND "accion" = ?
          AND "ventana_inicio" = ?
          AND "cantidad" = 1`);
    expect(sqlOf($queryRaw.mock.calls[1] as unknown[])).toBe(`
        SELECT 1 AS uno FROM "identidad"."limite_origen"
        WHERE "origen_hash" = ?
          AND "accion" = ?
          AND "ventana_inicio" = ?`);
  });

  it('cada servicio usa la tabla de su propio esquema', async () => {
    const $queryRaw = vi.fn().mockResolvedValue([{ cantidad: 1 }]);
    const service = new ServiceOriginLimitService({ $queryRaw, $executeRaw: vi.fn() }, fingerprinter, clock, {
      schema: 'organizacion',
      rules,
    });
    await service.consume('VER_INVITACION', '192.0.2.1');
    const sql = sqlOf($queryRaw.mock.calls[0] as unknown[]);
    expect(sql).toContain('INSERT INTO "organizacion"."limite_origen"');
    expect(sql).not.toContain('identidad');
  });

  it('rechaza nombres de esquema o tabla que no son identificadores simples', () => {
    const db = { $queryRaw: vi.fn(), $executeRaw: vi.fn() };
    for (const schema of ['Identidad', 'org"; DROP TABLE x; --', 'a.b', '']) {
      expect(() => new ServiceOriginLimitService(db, fingerprinter, clock, { schema, rules }), schema).toThrow();
    }
    expect(() => new ServiceOriginLimitService(db, fingerprinter, clock, { schema: 'organizacion', table: 'x y', rules })).toThrow();
  });
});
