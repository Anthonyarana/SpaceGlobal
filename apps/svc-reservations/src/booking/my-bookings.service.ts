// R4 T529 (FR-030, FR-031): «Mis reservas», el detalle y el horario guardado. Cada quien ve solo lo suyo; lo ajeno no existe.
import { Injectable } from '@nestjs/common';
import {
  type BookingDetail,
  type BookingList,
  type BookingListQuery,
  BOOKINGS_PAGE,
  type CurrentBooking,
  type HistoryBy,
  type HistoryStep,
} from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import { UUID } from '../access/resource-access.guard.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { dbNow, view } from './booking-view.js';
import { PaymentsService } from './payments.service.js';

const invalidCursor = () => Problems.validation([{ field: 'cursor', code: 'INVALID' }]);

/** El cursor es la última de la parte anterior: su lista, su inicio y su id. */
const cursorOf = (when: string, startsAt: Date, id: string) =>
  Buffer.from(`${when}|${startsAt.toISOString()}|${id}`).toString('base64url');

function readCursor(cursor: string, when: string) {
  const [list, at = '', id = ''] = Buffer.from(cursor, 'base64url').toString().split('|');
  const startsAt = new Date(at);
  if (list !== when || Number.isNaN(startsAt.getTime()) || !UUID.test(id)) throw invalidCursor();
  return { startsAt, id };
}

@Injectable()
export class MyBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly organizations: OrganizationsClient,
  ) {}

  /** Próximas, la más cercana primero; pasadas, la más reciente primero. El orden es (inicio, id), que no cambia. */
  async list(userId: string, { when, cursor }: BookingListQuery): Promise<BookingList> {
    const after = cursor ? readCursor(cursor, when) : null;
    const now = await dbNow(this.prisma);
    const upcoming: Prisma.BookingWhereInput = {
      OR: [
        { status: 'HELD', expiresAt: { gt: now } },
        { status: 'HELD', payingSince: { not: null } },
        { status: 'CONFIRMED', endsAt: { gt: now } },
      ],
    };
    const direction = when === 'upcoming' ? 'asc' : 'desc';
    const beyond = direction === 'asc' ? 'gt' : 'lt';
    const rows = await this.prisma.booking.findMany({
      where: {
        userId,
        AND: [
          when === 'upcoming' ? upcoming : { NOT: upcoming },
          after
            ? {
                OR: [
                  { startsAt: { [beyond]: after.startsAt } },
                  { startsAt: after.startsAt, id: { [beyond]: after.id } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ startsAt: direction }, { id: direction }],
      take: BOOKINGS_PAGE + 1,
    });
    const items = rows.slice(0, BOOKINGS_PAGE);
    const last = items.at(-1);
    return {
      items: items.map((row) => view(row, now)),
      ...(rows.length > BOOKINGS_PAGE && last ? { nextCursor: cursorOf(when, last.startsAt, last.id) } : {}),
    };
  }

  async current(userId: string): Promise<CurrentBooking> {
    const now = await dbNow(this.prisma);
    const row = await this.prisma.booking.findFirst({
      where: { userId, status: 'HELD', OR: [{ expiresAt: { gt: now } }, { payingSince: { not: null } }] },
    });
    return { booking: row ? view(row, now) : null };
  }

  /**
   * También es «comprobar pago»: si hay uno sin respuesta, se pregunta a finanzas antes de contestar. Confirmada o
   * completada, lleva la dirección exacta (FR-017), que se pide cada vez y no se guarda.
   */
  async detail(userId: string, bookingId: string): Promise<BookingDetail> {
    const find = async () => {
      const found = UUID.test(bookingId)
        ? await this.prisma.booking.findFirst({
            where: { id: bookingId, userId },
            include: { history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } },
          })
        : null;
      if (!found) throw Problems.notFound();
      return found;
    };
    let row = await find();
    if (row.status === 'HELD' && row.payingSince) {
      await this.payments.check(row.id);
      row = await find();
    }
    const booking = view(row, await dbNow(this.prisma));
    const history = row.history.map(({ status, at, by }) => ({
      status: status as HistoryStep,
      by: by as HistoryBy,
      // Venció a su hora, aunque se anotara después.
      at: (status === 'EXPIRED' && row.expiresAt && row.expiresAt < at ? row.expiresAt : at).toISOString(),
    }));
    // El barrido todavía no la anotó, pero ya venció.
    if (booking.status === 'EXPIRED' && row.status === 'HELD') {
      history.push({ status: 'EXPIRED', at: row.expiresAt!.toISOString(), by: 'SYSTEM' });
    }
    // Lo mismo con lo que ya terminó.
    if (booking.status === 'COMPLETED' && row.status === 'CONFIRMED') {
      history.push({ status: 'COMPLETED', at: row.endsAt.toISOString(), by: 'SYSTEM' });
    }
    if (booking.status !== 'CONFIRMED' && booking.status !== 'COMPLETED') return { ...booking, history };
    const { companyId, establishmentId } = row;
    const address = await this.organizations.address({ userId, companyId, establishmentId, bookingId: row.id });
    return { ...booking, history, ...(address ? { address } : { addressUnavailable: true as const }) };
  }
}
