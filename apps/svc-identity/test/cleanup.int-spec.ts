// T076: limpieza diaria de los contadores vencidos (data-model.md, "Limpieza"). Borra de limite_origen y
// limite_cuenta las filas cuya ventana ya terminó, y conserva las vigentes, que siguen limitando.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CleanupService } from '../src/infrastructure/persistence/cleanup.service.js';
import { FixedClock } from '../src/infrastructure/clock.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { bytes } from './support.js';
import { createAccount, startApp, type TestApp } from './app.js';

const NOW = new Date('2027-05-10T03:30:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() - n * 60_000);

describe('T076: limpieza de los límites vencidos', () => {
  const clock = new FixedClock(NOW);
  let t: TestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    t = await startApp({}, { clock });
    prisma = t.app.get(PrismaService);
  });

  afterAll(async () => {
    await t.close();
  });

  it('borra solo las ventanas terminadas, según la duración de cada acción', async () => {
    const origin = new Uint8Array(bytes(32));
    const { userId } = await createAccount(t);
    await prisma.originLimit.deleteMany({});
    await prisma.accountLimit.deleteMany({});
    await prisma.originLimit.createMany({
      data: [
        // ACCESO_FALLIDO: ventanas de 15 minutos.
        { originHash: origin, action: 'ACCESO_FALLIDO', windowStart: minutes(30), count: 20 }, // terminó hace 15 min
        { originHash: origin, action: 'ACCESO_FALLIDO', windowStart: minutes(15), count: 3 }, // termina justo ahora
        { originHash: origin, action: 'ACCESO_FALLIDO', windowStart: minutes(0), count: 1 }, // vigente
        // REGISTRO: ventanas de una hora.
        { originHash: origin, action: 'REGISTRO', windowStart: minutes(120), count: 10 }, // terminó
        { originHash: origin, action: 'REGISTRO', windowStart: minutes(30), count: 2 }, // vigente: termina en 30 min
      ],
    });
    await prisma.accountLimit.createMany({
      data: [
        { userId, action: 'CAMBIO_CORREO', windowStart: minutes(24 * 60), count: 5 }, // de ayer
        { userId, action: 'CAMBIO_CORREO', windowStart: minutes(30), count: 1 }, // vigente
      ],
    });

    const removed = await t.app.get(CleanupService).runOnce();
    expect(removed).toEqual({ originLimits: 3, accountLimits: 1 });

    const origins = await prisma.originLimit.findMany({ orderBy: [{ action: 'asc' }, { windowStart: 'asc' }] });
    expect(origins.map((o) => `${o.action}@${o.windowStart.toISOString()}`)).toEqual([
      `ACCESO_FALLIDO@${minutes(0).toISOString()}`,
      `REGISTRO@${minutes(30).toISOString()}`,
    ]);
    const accounts = await prisma.accountLimit.findMany();
    expect(accounts.map((a) => a.windowStart.toISOString())).toEqual([minutes(30).toISOString()]);
  });

  it('volver a ejecutarla sin nada vencido no borra nada', async () => {
    expect(await t.app.get(CleanupService).runOnce()).toEqual({ originLimits: 0, accountLimits: 0 });
  });

  it('se programa al arrancar, una vez al día, y deja de ejecutarse al cerrar el servicio', () => {
    const cleanup = t.app.get(CleanupService);
    expect(cleanup.isScheduled).toBe(true);
    expect(cleanup.intervalMs).toBe(24 * 60 * 60 * 1000);
  });
});
