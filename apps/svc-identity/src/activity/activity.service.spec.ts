import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../infrastructure/clock.js';
import { requestContext } from '../infrastructure/http/request-context.js';
import type { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { ActivityAction, ActivityService, type TrackedField } from './activity.service.js';

function setup() {
  const create = vi.fn().mockResolvedValue({});
  const prisma = { activityLog: { create } } as unknown as PrismaService;
  const clock = new FixedClock(new Date('2026-12-23T15:00:00Z'));
  return { service: new ActivityService(prisma, clock), create };
}

describe('ActivityService', () => {
  it('guarda acción, responsable, motivo, campos, correlación y fecha (FR-027)', async () => {
    const { service, create } = setup();
    await requestContext.run({ correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' }, () =>
      service.record({
        action: ActivityAction.PROFILE_UPDATED,
        userId: 'u1',
        actorId: 'u1',
        reason: 'SOLICITUD_TITULAR',
        fields: ['nombre', 'telefono', 'nombre'],
      }),
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'DATOS_CORREGIDOS',
        userId: 'u1',
        actorId: 'u1',
        reason: 'SOLICITUD_TITULAR',
        fields: ['nombre', 'telefono'],
        correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
        occurredAt: new Date('2026-12-23T15:00:00Z'),
      },
    });
  });

  it('admite cuenta desconocida (correo inexistente)', async () => {
    const { service, create } = setup();
    await service.record({ action: ActivityAction.LOGIN_FAILED, reason: 'CUENTA_INEXISTENTE' });
    const data = (create.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data['userId']).toBeNull();
    expect(data['correlationId']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rechaza motivos en texto libre: podrían llevar datos personales', async () => {
    const { service, create } = setup();
    await expect(
      service.record({ action: ActivityAction.LOGIN_FAILED, reason: 'falló ana@ejemplo.com' }),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza nombres de campo que no son de la lista', async () => {
    const { service } = setup();
    await expect(
      service.record({ action: ActivityAction.PROFILE_UPDATED, fields: ['ana@ejemplo.com' as TrackedField] }),
    ).rejects.toThrow();
  });

  it('usa la transacción recibida', async () => {
    const { service, create } = setup();
    const txCreate = vi.fn().mockResolvedValue({});
    const tx = { activityLog: { create: txCreate } } as never;
    await service.record({ action: ActivityAction.ACCOUNT_CREATED, userId: 'u1', actorId: 'u1' }, tx);
    expect(txCreate).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  });
});
