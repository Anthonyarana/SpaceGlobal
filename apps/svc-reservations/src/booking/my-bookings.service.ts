// R4 T529 y T550 (FR-030, FR-031): «Mis reservas», el detalle y el horario guardado. Cada quien ve lo suyo y lo de su
// negocio según su papel (business.ts); lo ajeno no existe.
import { Injectable } from '@nestjs/common';
import {
  type Booking,
  type Booker,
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
import { CatalogClient } from '../catalog-client/catalog-client.js';
import type { Prisma, Booking as Row } from '../generated/prisma/client.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { administers, isMember, visibleTo } from './business.js';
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
    private readonly catalog: CatalogClient,
    private readonly identity: IdentityClient,
  ) {}

  /** Próximas, la más cercana primero; pasadas, la más reciente primero. El orden es (inicio, id), que no cambia. */
  async list(userId: string, { when, cursor, companyId }: BookingListQuery): Promise<BookingList> {
    // La lista de un negocio es otra lista: su cursor no sirve en la de todas.
    const name = companyId ? `${when}:${companyId.toLowerCase()}` : when;
    const after = cursor ? readCursor(cursor, name) : null;
    const memberships = await this.memberships(userId, companyId);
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
        AND: [
          visibleTo(userId, memberships ?? []),
          companyId ? { requesterCompanyId: companyId } : {},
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
      items: await this.named(userId, items, items.map((row) => view(row, now))),
      ...(rows.length > BOOKINGS_PAGE && last ? { nextCursor: cursorOf(name, last.startsAt, last.id) } : {}),
      ...(memberships ? {} : { businessUnavailable: true as const }),
    };
  }

  /**
   * Los negocios de la persona, o `null` si organizaciones no responde: se sigue viendo lo personal, que no depende de
   * ella, y se avisa que falta lo de un negocio, que no se muestra sin poder comprobarlo.
   */
  private async memberships(userId: string, companyId?: string): Promise<Booker['memberships'] | null> {
    let memberships: Booker['memberships'];
    try {
      memberships = (await this.organizations.booker({ userId })).memberships;
    } catch (error) {
      if (companyId) throw error;
      return null;
    }
    if (companyId && !isMember(memberships, companyId)) throw Problems.notFound();
    return memberships;
  }

  /**
   * Para lo hecho a nombre de un negocio: su nombre público y, si la hizo otra persona, quién. Los nombres se piden al
   * mostrar y no se guardan; si no se pueden consultar, sale sin ellos.
   */
  private async named<T extends Booking>(viewerId: string, rows: Row[], bookings: T[]): Promise<T[]> {
    const companies = [...new Set(rows.flatMap((r) => (r.requesterCompanyId ? [r.requesterCompanyId] : [])))];
    if (companies.length === 0) return bookings;
    const others = [...new Set(rows.filter((r) => r.requesterCompanyId && r.userId !== viewerId).map((r) => r.userId))];
    const [businesses, people] = await Promise.all([
      this.catalog.businessNames(companies).catch(() => new Map<string, string>()),
      others.length > 0 ? this.identity.names(viewerId, others) : new Map<string, string>(),
    ]);
    return bookings.map((booking, i) => {
      const row = rows[i]!;
      if (!row.requesterCompanyId) return booking;
      const onBehalfOf = businesses.get(row.requesterCompanyId);
      const bookedBy = people.get(row.userId);
      return {
        ...booking,
        ...(onBehalfOf ? { onBehalfOf } : {}),
        ...(row.userId !== viewerId ? { byOther: true as const, ...(bookedBy ? { bookedBy } : {}) } : {}),
      };
    });
  }

  async current(userId: string): Promise<CurrentBooking> {
    const now = await dbNow(this.prisma);
    const row = await this.prisma.booking.findFirst({
      where: { userId, status: 'HELD', OR: [{ expiresAt: { gt: now } }, { payingSince: { not: null } }] },
    });
    if (!row) return { booking: null };
    if (row.requesterCompanyId) {
      const { memberships } = await this.organizations.booker({ userId });
      if (!isMember(memberships, row.requesterCompanyId)) return { booking: null };
    }
    const [booking] = await this.named(userId, [row], [view(row, now)]);
    return { booking: booking! };
  }

  /**
   * También es «comprobar pago»: si hay uno sin respuesta, se pregunta a finanzas antes de contestar. Confirmada o
   * completada, lleva la dirección exacta (FR-017), que se pide cada vez y no se guarda.
   */
  async detail(userId: string, bookingId: string): Promise<BookingDetail> {
    const find = async () => {
      const found = UUID.test(bookingId)
        ? await this.prisma.booking.findUnique({
            where: { id: bookingId },
            include: { history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } },
          })
        : null;
      if (!found || !(await this.maySee(userId, found))) throw Problems.notFound();
      return found;
    };
    let row = await find();
    if (row.status === 'HELD' && row.payingSince) {
      await this.payments.check(row.id);
      row = await find();
    }
    const [booking] = (await this.named(userId, [row], [view(row, await dbNow(this.prisma))])) as [Booking];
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

  /** Lo personal, solo su dueña y sin preguntar a nadie; lo de un negocio, según el papel que tenga ahora. */
  private async maySee(userId: string, row: Row): Promise<boolean> {
    const company = row.requesterCompanyId;
    if (!company) return row.userId === userId;
    const { memberships } = await this.organizations.booker({ userId });
    return administers(memberships, company) || (row.userId === userId && isMember(memberships, company));
  }
}
