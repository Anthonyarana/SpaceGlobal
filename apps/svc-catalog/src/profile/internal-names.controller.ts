// R4 fase 7: POST /internal/companies/names. Reservas pide el nombre público de los negocios que reservan.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type BusinessNames, type BusinessNamesQuery, businessNamesQuerySchema } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { ReservationsTokenGuard } from '../resources/reservations-token.guard.js';

@Controller('internal/companies')
@UseGuards(ReservationsTokenGuard)
export class InternalNamesController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('names')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async names(@Body(new ZodValidationPipe(businessNamesQuerySchema)) body: BusinessNamesQuery): Promise<BusinessNames> {
    const rows = await this.prisma.publicProfile.findMany({
      where: { companyId: { in: body.companyIds } },
      select: { companyId: true, publicName: true },
    });
    // Puede haber perfil solo con logotipo.
    return { names: rows.flatMap(({ companyId, publicName }) => (publicName ? [{ companyId, publicName }] : [])) };
  }
}
