// R2 T181: estado e historial de verificación (FR-029 a FR-031). El historial solo lo ve quien administra; los
// nombres se piden a identidad, porque este servicio no guarda datos de las personas (principio III).
import { Injectable } from '@nestjs/common';
import type { CompanyRole, Verification } from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import { STATUS_FROM_DB } from '../companies/companies.service.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

/** Cambios que hace la propia gente del negocio. */
const BUSINESS_REASONS = new Set(['RUC_CORREGIDO', 'TIPO_CORREGIDO', 'DOCUMENTOS_ENVIADOS']);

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

    // Solo se nombra a la gente del negocio; al personal se le muestra como "SpaceGlobal" (spec 003, FR-025).
    const byBusiness = (reason: string) => BUSINESS_REASONS.has(reason);
    const userIds = [
      ...new Set(file.verifications.flatMap((v) => (byBusiness(v.reason) ? (v.responsibleUserId ?? []) : []))),
    ].slice(0, 200);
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
      const staff = v.responsibleType === 'USUARIO' && !byBusiness(v.reason);
      const name = v.responsibleUserId && !staff ? names.get(v.responsibleUserId) : undefined;
      return {
        status: STATUS_FROM_DB[v.status] ?? 'PENDING',
        responsible: staff ? 'STAFF' : v.responsibleType === 'USUARIO' ? 'USER' : 'SYSTEM',
        ...(name ? { responsibleName: name } : {}),
        reason: v.reason,
        occurredAt: v.occurredAt.toISOString(),
      };
    });
    return result;
  }
}
