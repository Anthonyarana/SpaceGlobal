// R2 T135: el registro de actividad no guarda datos personales legibles (FR-032, RN-014; principio IX, regla 5).
import { requestContext } from '@spaceglobal/service-kit';
import { describe, expect, it, vi } from 'vitest';
import { ActivityService } from './activity.service.js';

const COMPANY = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const USER = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';

function setup() {
  const create = vi.fn().mockResolvedValue({});
  const prisma = { activityLog: { create } };
  return { service: new ActivityService(prisma as never), create, prisma };
}

describe('ActivityService', () => {
  it('guarda tipo, responsable, empresa, motivo y el identificador de correlación de la petición', async () => {
    const { service, create } = setup();
    await requestContext.run({ correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d60' }, () =>
      service.record({ type: 'EMPRESA_REGISTRADA', actorUserId: USER, companyId: COMPANY, reason: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS' }),
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        type: 'EMPRESA_REGISTRADA',
        actorUserId: USER,
        companyId: COMPANY,
        objectId: null,
        reason: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS',
        correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d60',
        detail: {},
      },
    });
  });

  it('escribe con el cliente de la transacción cuando se le pasa, para que todo se confirme junto', async () => {
    const { service, create } = setup();
    const txCreate = vi.fn().mockResolvedValue({});
    await service.record({ type: 'MIEMBRO_SALIO', actorUserId: USER, companyId: COMPANY }, {
      activityLog: { create: txCreate },
    } as never);
    expect(txCreate).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it('admite en el detalle códigos, identificadores, números y verdadero o falso', async () => {
    const { service, create } = setup();
    await service.record({
      type: 'INVITACION_CANCELADA',
      actorUserId: USER,
      companyId: COMPANY,
      reason: 'CREADORA_DEJO_DE_ADMINISTRAR',
      detail: { causa: 'ACCESO_RETIRADO', invitaciones: 3, automatica: true, creadora: USER },
    });
    expect((create.mock.calls[0]?.[0] as { data: { detail: unknown } }).data.detail).toEqual({
      causa: 'ACCESO_RETIRADO',
      invitaciones: 3,
      automatica: true,
      creadora: USER,
    });
  });

  it('rechaza un tipo que no es de data-model.md', async () => {
    const { service, create } = setup();
    await expect(service.record({ type: 'EMPRESA_BORRADA' as never })).rejects.toThrow(/tipo de actividad/i);
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza un motivo que no es un código', async () => {
    const { service } = setup();
    await expect(service.record({ type: 'EMPRESA_CORREGIDA', reason: 'la administradora cambió la dirección' })).rejects.toThrow(
      /motivo/,
    );
  });

  it.each<[Record<string, unknown>, string]>([
    [{ razonSocial: 'Comercial Ficticia S.A.' }, 'campo sensible'],
    [{ ruc: '1790000000001' }, 'campo sensible'],
    [{ dirección: 'Av. Inventada' }, 'campo sensible'],
    [{ comentario: 'Comercial Ficticia S.A.' }, 'texto libre'],
    [{ cambios: { legalName: 'x' } }, 'objeto anidado'],
  ])('rechaza el detalle %o (%s) sin escribir nada', async (detail) => {
    const { service, create } = setup();
    await expect(service.record({ type: 'EMPRESA_CORREGIDA', detail: detail as never })).rejects.toThrow(/detalle/);
    expect(create).not.toHaveBeenCalled();
  });
});
