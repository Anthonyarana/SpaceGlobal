// R2B T313: GET /panel, la entrada al panel interno. Quien no es una cuenta interna recibe 404 (FR-005).
import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type { Panel } from '@spaceglobal/contracts';
import { InternalAccount } from '@spaceglobal/service-kit';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { currentRoles } from '../sessions/session.service.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';

@Controller('panel')
@UseGuards(SessionGuard)
@InternalAccount()
export class PanelController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async panel(@CurrentSession() session: ActiveSession): Promise<Panel> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { roles: currentRoles(this.clock.now()) },
    });
    return { roles: [...new Set(user.roles.map((r) => r.role.code))].sort(), permissions: session.permissions };
  }
}
