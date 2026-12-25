// R2 T216: la limpieza borra lo vencido, deja lo vigente y no toca la actividad.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CleanupService } from '../src/infrastructure/persistence/cleanup.service.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { startCompaniesApp } from './companies-app.js';

const HOUR = 3600 * 1000;

describe('limpieza diaria', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('borra los intentos de más de 24 horas y las ventanas terminadas, y nada más', async () => {
    const prisma = ctx.app.get(PrismaService);
    const cleanup = ctx.app.get(CleanupService);
    const userId = randomUUID();
    const ago = (ms: number) => new Date(Date.now() - ms);
    await prisma.limitedAttempt.createMany({
      data: [25 * HOUR, 23 * HOUR].map((ms) => ({ userId, action: 'REGISTRO_EMPRESA', occurredAt: ago(ms) })),
    });
    const key = randomBytes(32);
    await prisma.originLimit.createMany({
      data: [HOUR, 1000].map((ms) => ({
        originHash: new Uint8Array(key),
        action: 'VER_INVITACION',
        windowStart: ago(ms),
        count: 1,
      })),
    });
    await prisma.activityLog.create({
      data: { type: 'LIMITE_ALCANZADO', actorUserId: userId, occurredAt: ago(48 * HOUR) },
    });

    expect(cleanup.isScheduled).toBe(true);
    const removed = await cleanup.runOnce();
    expect(removed.attempts).toBeGreaterThanOrEqual(1);
    expect(removed.originLimits).toBeGreaterThanOrEqual(1);
    expect(await prisma.limitedAttempt.count({ where: { userId } })).toBe(1);
    expect(await prisma.originLimit.count({ where: { originHash: new Uint8Array(key) } })).toBe(1);
    expect(await prisma.activityLog.count({ where: { actorUserId: userId } })).toBe(1);
  });
});
