// R2B fase 6: los cargos del personal y quién los tuvo, para filtrar los historiales por cargo. El cargo que cuenta es
// el que la persona tenía al hacer cada cosa: quien pasó de agente a gerente aparece en los dos, cada uno en su época.
import { Injectable } from '@nestjs/common';
import type { StaffRole } from '@spaceglobal/contracts';
import { CLIENT_ROLE } from '../accounts/accounts.repository.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

@Injectable()
export class StaffRolesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<StaffRole[]> {
    const roles = await this.prisma.role.findMany({
      where: { code: { not: CLIENT_ROLE } },
      orderBy: { name: 'asc' },
      select: {
        code: true,
        name: true,
        level: true,
        users: { select: { userId: true, validFrom: true, validUntil: true } },
      },
    });
    return roles.map((role) => ({
      code: role.code,
      name: role.name,
      level: role.level as StaffRole['level'],
      terms: role.users.map((u) => ({
        userId: u.userId,
        from: u.validFrom.toISOString(),
        until: u.validUntil?.toISOString() ?? null,
      })),
    }));
  }
}
