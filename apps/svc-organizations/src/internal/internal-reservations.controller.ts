// R4 T511 y T546: rutas internas para reservas (specs/005-reservations/contracts/internal-api.yaml).
// - `booker`: qué es una persona en un negocio y si el negocio está verificado. Sin nombres, RUC ni direcciones.
// - `address` (FR-017): la dirección exacta de un establecimiento, para quien reservó. Quién puede verla lo decide
//   reservas; aquí queda registrado cada acceso, sin la dirección.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  type PlaceAddress,
  type PlaceAddressQuery,
  placeAddressQuerySchema,
  type Booker,
  type BookerQuery,
  bookerQuerySchema,
} from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import { ActivityService } from '../activity/activity.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { ReservationsTokenGuard } from './service-token.guard.js';

@Controller('internal/reservations')
@UseGuards(ReservationsTokenGuard)
export class InternalReservationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly activity: ActivityService,
  ) {}

  @Post('address')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async address(@Body(new ZodValidationPipe(placeAddressQuerySchema)) body: PlaceAddressQuery): Promise<PlaceAddress> {
    const { userId, companyId, establishmentId, bookingId } = body;
    const place = await this.prisma.establishment.findFirst({
      where: { id: establishmentId, companyId },
      select: { addressEncrypted: true, city: { select: { seatName: true, division: { select: { name: true } } } } },
    });
    if (!place) throw Problems.notFound();
    // Antes de entregarla: si no se puede anotar, no sale.
    await this.activity.record({
      type: 'DIRECCION_CONSULTADA',
      actorUserId: userId,
      companyId,
      objectId: establishmentId,
      detail: { reservaId: bookingId },
    });
    const street = this.crypto.decrypt(place.addressEncrypted, 'establecimiento.direccion');
    // La vigente (spec 005, "Casos límite"), con la ciudad y la provincia.
    return { address: `${street}, ${place.city.seatName}, ${place.city.division.name}` };
  }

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
