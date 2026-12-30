// R4 T511 y T546: rutas internas para reservas (specs/005-reservations/contracts/internal-api.yaml).
// - `booker`: qué es una persona en un negocio, si puede reservar a nombre de otro y en cuáles está. Sin nombres, RUC
//   ni direcciones.
// - `address` (FR-017): la dirección exacta de un establecimiento, para quien reservó. Quién puede verla lo decide
//   reservas; aquí queda registrado cada acceso, sin la dirección.
// - `suspended` (FR-025): los avisos de suspensión guardados, por si Redis perdió alguno.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  type PlaceAddress,
  type PlaceAddressQuery,
  placeAddressQuerySchema,
  type Booker,
  type BookerQuery,
  bookerQuerySchema,
  COMPANY_SUSPENDED,
  type Suspensions,
  SUSPENSIONS_PAGE,
  type SuspensionsQuery,
  suspensionsQuerySchema,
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

  @Post('suspended')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async suspended(@Body(new ZodValidationPipe(suspensionsQuerySchema)) body: SuspensionsQuery): Promise<Suspensions> {
    // Comparado en la base, con toda su precisión. Con uno que no existe, desde el principio.
    const rows = await this.prisma.$queryRaw<Array<{ eventId: string; companyId: string; occurredAt: Date }>>`
      SELECT e.id AS "eventId", e.empresa_id AS "companyId", e.ocurrido_en AS "occurredAt"
        FROM organizacion.evento_outbox e
        LEFT JOIN organizacion.evento_outbox last ON last.id = ${body.afterEventId ?? null}::uuid
       WHERE e.tipo = ${COMPANY_SUSPENDED} AND (last.id IS NULL OR (e.ocurrido_en, e.id) > (last.ocurrido_en, last.id))
       ORDER BY e.ocurrido_en, e.id LIMIT ${SUSPENSIONS_PAGE + 1}`;
    const events = rows.slice(0, SUSPENSIONS_PAGE).map((e) => ({ ...e, occurredAt: e.occurredAt.toISOString() }));
    return { events, ...(rows.length > SUSPENSIONS_PAGE ? { next: events.at(-1)!.eventId } : {}) };
  }

  @Post('booker')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async booker(@Body(new ZodValidationPipe(bookerQuerySchema)) body: BookerQuery): Promise<Booker> {
    const { userId, offeringCompanyId, onBehalfOfCompanyId } = body;
    const members = await this.prisma.member.findMany({
      where: { userId, until: null },
      select: { companyId: true, role: true, canBook: true },
      orderBy: { since: 'asc' },
    });
    const of = (companyId: string | undefined) => members.find((m) => m.companyId === companyId?.toLowerCase());
    const roleOf = (role: string) => (role === 'ADMINISTRADORA' ? ('ADMINISTRATOR' as const) : ('MEMBER' as const));
    const status = async (companyId: string) =>
      (await this.prisma.verificationFile.findUnique({ where: { companyId }, select: { status: true } }))?.status;

    const offering = of(offeringCompanyId);
    let onBehalfOf: Booker['onBehalfOf'];
    if (onBehalfOfCompanyId) {
      const own = of(onBehalfOfCompanyId);
      // A quien no puede no se le dice el estado del negocio.
      if (!own || (own.role !== 'ADMINISTRADORA' && !own.canBook)) {
        onBehalfOf = { allowed: false, reason: 'NOT_AUTHORIZED' };
      } else {
        onBehalfOf =
          (await status(own.companyId)) === 'SUSPENDIDA' ? { allowed: false, reason: 'SUSPENDED' } : { allowed: true };
      }
    }
    return {
      offering: offering
        ? { role: roleOf(offering.role), verified: (await status(offering.companyId)) === 'VERIFICADA' }
        : { role: null, verified: false },
      ...(onBehalfOf ? { onBehalfOf } : {}),
      memberships: members.map((m) => ({ companyId: m.companyId, role: roleOf(m.role) })),
    };
  }
}
