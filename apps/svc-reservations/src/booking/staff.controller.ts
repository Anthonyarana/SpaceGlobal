// R4 T561 (FR-025, SC-005): antes de suspender, el personal ve cuántas reservas se anularán. Solo el número.
import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import type { AnnulmentPreview } from '@spaceglobal/contracts';
import { Problems, RequirePermission } from '@spaceglobal/service-kit';
import { UUID } from '../access/resource-access.guard.js';
import { SessionGuard } from '../identity-client/session.guard.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { dbNow } from './booking-view.js';

@Controller('staff/companies/:companyId')
@UseGuards(SessionGuard)
export class StaffController {
  constructor(private readonly prisma: PrismaService) {}

  /** Las mismas que anularía la suspensión ahora (suspensions.service.ts): confirmadas que no han empezado. */
  @Get('annulment-preview')
  @RequirePermission('NEGOCIOS_DECIDIR')
  @Header('Cache-Control', 'no-store')
  async preview(@Param('companyId') companyId: string): Promise<AnnulmentPreview> {
    if (!UUID.test(companyId)) throw Problems.notFound();
    const now = await dbNow(this.prisma);
    return {
      count: await this.prisma.booking.count({ where: { companyId, status: 'CONFIRMED', startsAt: { gt: now } } }),
    };
  }
}
