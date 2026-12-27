// R3 T406: nombre público (FR-030) y sus nombres anteriores (FR-035). Se guarda sobre la versión que la persona abrió:
// si otra la cambió, 409 con los datos actuales y no se pisa nada.
import { Injectable } from '@nestjs/common';
import { CatalogProblemCode, type Profile, type ProfileUpdate, type StaffProfile } from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

const isDuplicate = (error: unknown) => (error as { code?: unknown }).code === 'P2002';

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async get(companyId: string): Promise<Profile> {
    const row = await this.prisma.publicProfile.findUnique({ where: { companyId } });
    return { publicName: row?.publicName ?? null, logoId: row?.logoId ?? null, version: row?.version ?? 0 };
  }

  async rename(userId: string, companyId: string, { publicName, version }: ProfileUpdate): Promise<Profile> {
    const current = await this.get(companyId);
    // Ya se llama así: no hay nada que guardar. También cuando se repite porque se perdió la respuesta.
    if (current.publicName === publicName) return current;
    if (current.version !== version) throw await this.conflict(companyId);
    try {
      const saved = await this.prisma.$transaction(async (tx) => {
        if (version === 0) {
          await tx.publicProfile.create({ data: { companyId, publicName } });
        } else {
          const { count } = await tx.publicProfile.updateMany({
            where: { companyId, version },
            data: { publicName, version: { increment: 1 } },
          });
          if (count === 0) return false;
        }
        await tx.publicNameHistory.create({ data: { companyId, publicName, userId } });
        return true;
      });
      if (!saved) throw await this.conflict(companyId);
    } catch (error) {
      // Dos primeros nombres a la vez: gana uno.
      if (isDuplicate(error)) throw await this.conflict(companyId);
      throw error;
    }
    return { publicName, logoId: current.logoId, version: version + 1 };
  }

  async forStaff(companyId: string): Promise<StaffProfile> {
    const history = await this.prisma.publicNameHistory.findMany({
      where: { companyId },
      orderBy: [{ since: 'desc' }, { id: 'desc' }],
      select: { publicName: true, since: true },
    });
    return {
      publicName: history[0]?.publicName ?? null,
      history: history.map((h) => ({ publicName: h.publicName, since: h.since.toISOString() })),
    };
  }

  async conflict(companyId: string): Promise<ProblemException> {
    return new ProblemException({
      status: 409,
      code: CatalogProblemCode.VERSION_CONFLICT,
      title: 'Los datos cambiaron',
      current: await this.get(companyId),
    });
  }
}
