// R4 T554 (FR-031, FR-032): lo que le han reservado a un negocio. Lo ven solo quienes lo administran. El nombre y el
// correo se piden a identidad cada vez, que lo registra, y no se guardan.
import { Injectable } from '@nestjs/common';
import {
  BOOKINGS_PAGE,
  type ReceivedBooking,
  type ReceivedDetail,
  type ReceivedList,
  type ReceivedListQuery,
  type ReceivedSummary,
  ReservationProblemCode,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { UUID } from '../access/resource-access.guard.js';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import type { Prisma, Booking as Row } from '../generated/prisma/client.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { dbNow, historyOf, view } from './booking-view.js';

/**
 * Solo lo que llegó a confirmarse (también si después se anuló): a quien lo ofrece se le muestra el nombre y el correo
 * desde que la persona paga, nunca por un horario guardado.
 */
const received = (companyId: string): Prisma.BookingWhereInput => ({
  companyId,
  history: { some: { status: 'CONFIRMED' } },
});

const invalidCursor = () => Problems.validation([{ field: 'cursor', code: 'INVALID' }]);

@Injectable()
export class ReceivedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
    private readonly catalog: CatalogClient,
    private readonly identity: IdentityClient,
  ) {}

  /** Lo último que se reservó, primero. Listar no cambia cuáles son nuevas. */
  async list(companyId: string, userId: string, { cursor }: ReceivedListQuery): Promise<ReceivedList> {
    await this.administrator(companyId, userId);
    const after = cursor ? await this.cursorRow(companyId, cursor) : null;
    const rows = await this.prisma.booking.findMany({
      where: {
        AND: [
          received(companyId),
          after
            ? {
                OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }],
              }
            : {},
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: BOOKINGS_PAGE + 1,
    });
    const items = rows.slice(0, BOOKINGS_PAGE);
    const people =
      items.length > 0 ? await this.identity.contacts(userId, [...new Set(items.map((r) => r.userId))]) : null;
    return {
      items: await this.present(items, people),
      ...(rows.length > BOOKINGS_PAGE ? { nextCursor: items.at(-1)!.id } : {}),
    };
  }

  async summary(companyId: string, userId: string): Promise<ReceivedSummary> {
    await this.administrator(companyId, userId);
    return {
      new: await this.prisma.booking.count({
        where: { ...received(companyId), viewedAt: null },
      }),
    };
  }

  /**
   * Abrirla la deja de contar como nueva, para todas las administradoras. Si no se puede saber quién reservó, no se
   * entrega ni se da por vista.
   */
  async detail(companyId: string, userId: string, bookingId: string): Promise<ReceivedDetail> {
    await this.administrator(companyId, userId);
    const row = UUID.test(bookingId)
      ? await this.prisma.booking.findFirst({
          where: { AND: [{ id: bookingId }, received(companyId)] },
          include: { history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } },
        })
      : null;
    if (!row) throw Problems.notFound();
    const people = await this.identity.contacts(userId, [row.userId]);
    if (!people) throw Problems.unavailable();
    await this.prisma.booking.updateMany({
      where: { id: row.id, viewedAt: null },
      data: { viewedAt: await dbNow(this.prisma) },
    });
    const [item] = (await this.present([{ ...row, viewedAt: row.viewedAt ?? new Date() }], people)) as [
      ReceivedBooking,
    ];
    return {
      ...item,
      cancellation: row.cancellation as ReceivedDetail['cancellation'],
      history: historyOf(row, item.status),
    };
  }

  /** Quien no es del negocio recibe 404; un miembro, 403. No exige verificado: lo reservado sigue en pie. */
  private async administrator(companyId: string, userId: string): Promise<void> {
    const role = UUID.test(companyId)
      ? (
          await this.organizations.booker({
            userId,
            offeringCompanyId: companyId,
          })
        ).offering.role
      : null;
    if (!role) throw Problems.notFound();
    if (role !== 'ADMINISTRATOR') {
      const code = ReservationProblemCode.FORBIDDEN_ROLE;
      throw new ProblemException({
        status: 403,
        code,
        title: 'Solo quien administra puede hacerlo',
      });
    }
  }

  /** El cursor es el id de la última de la parte anterior, que tiene que ser de este negocio. */
  private async cursorRow(companyId: string, cursor: string) {
    const row = UUID.test(cursor)
      ? await this.prisma.booking.findFirst({
          where: { AND: [{ id: cursor }, received(companyId)] },
          select: { id: true, createdAt: true },
        })
      : null;
    if (!row) throw invalidCursor();
    return row;
  }

  /** Solo lo que el negocio necesita: ni ids de personas, ni el del negocio por el que se reservó. */
  private async present(
    rows: Row[],
    people: Awaited<ReturnType<IdentityClient['contacts']>>,
  ): Promise<ReceivedBooking[]> {
    const companies = [...new Set(rows.flatMap((r) => (r.requesterCompanyId ? [r.requesterCompanyId] : [])))];
    const businesses =
      companies.length > 0
        ? await this.catalog.businessNames(companies).catch(() => new Map<string, string>())
        : new Map<string, string>();
    const now = await dbNow(this.prisma);
    return rows.map((row) => {
      const { id, offerId, status, title, from, to, timeZone, quantity, total, currency } = view(row, now);
      const person = people?.get(row.userId);
      const onBehalfOf = row.requesterCompanyId ? businesses.get(row.requesterCompanyId) : undefined;
      return {
        id,
        offerId,
        status,
        title,
        from,
        to,
        timeZone,
        quantity,
        total,
        currency,
        ...(person?.name ? { bookedBy: person.name } : {}),
        ...(person?.email ? { email: person.email } : {}),
        ...(row.requesterCompanyId ? { forBusiness: true as const } : {}),
        ...(onBehalfOf ? { onBehalfOf } : {}),
        isNew: row.viewedAt === null,
      };
    });
  }
}
