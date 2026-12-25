// R2 T181: estado e historial de verificación (FR-029 a FR-031). El historial solo lo ve quien administra; los
// nombres se piden a identidad, porque este servicio no guarda datos de las personas (principio III).
import { Injectable } from '@nestjs/common';
import type { CompanyRole, Verification } from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import { STATUS_FROM_DB } from '../companies/companies.service.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

@Injectable()
export class VerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
  ) {}

  async get(userId: string, companyId: string, role: CompanyRole): Promise<Verification> {
    const file = await this.prisma.verificationFile.findUnique({
      where: { companyId },
      include: { verifications: { orderBy: { occurredAt: 'desc' } } },
    });
    if (!file) throw Problems.notFound();
    const status = STATUS_FROM_DB[file.status] ?? 'PENDING';
    const result: Verification = { status, explanation: `VERIFICATION_${status}` };
    if (role !== 'ADMINISTRATOR') return result;

    const userIds = [...new Set(file.verifications.flatMap((v) => v.responsibleUserId ?? []))].slice(0, 200);
    const users = userIds.length
      ? await this.identity.displayUsers({
          requesterUserId: userId,
          purpose: 'VERIFICATION_HISTORY',
          fields: ['name'],
          userIds,
        })
      : [];
    const names = new Map(users.map((u) => [u.userId, u.name]));
    result.history = file.verifications.map((v) => {
      const name = v.responsibleUserId ? names.get(v.responsibleUserId) : undefined;
      return {
        status: STATUS_FROM_DB[v.status] ?? 'PENDING',
        responsible: v.responsibleType === 'USUARIO' ? 'USER' : 'SYSTEM',
        ...(name ? { responsibleName: name } : {}),
        reason: v.reason,
        occurredAt: v.occurredAt.toISOString(),
      };
    });
    return result;
  }
}
