// R4 T511: POST /internal/reservations/booker (specs/005-reservations/contracts/internal-api.yaml). Reservas pregunta qué
// es una persona en un negocio y si el negocio está verificado. Sin nombres, RUC ni direcciones.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type Booker, type BookerQuery, bookerQuerySchema } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { ReservationsTokenGuard } from './service-token.guard.js';

@Controller('internal/reservations')
@UseGuards(ReservationsTokenGuard)
export class InternalReservationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('booker')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async booker(@Body(new ZodValidationPipe(bookerQuerySchema)) body: BookerQuery): Promise<Booker> {
    const { userId, offeringCompanyId: companyId } = body;
    const member = await this.prisma.member.findFirst({
      where: { companyId, userId, until: null },
      select: { role: true },
    });
    if (!member) return { offering: { role: null, verified: false } };
    const file = await this.prisma.verificationFile.findUnique({ where: { companyId }, select: { status: true } });
    return {
      offering: {
        role: member.role === 'ADMINISTRADORA' ? 'ADMINISTRATOR' : 'MEMBER',
        verified: file?.status === 'VERIFICADA',
      },
    };
  }
}
