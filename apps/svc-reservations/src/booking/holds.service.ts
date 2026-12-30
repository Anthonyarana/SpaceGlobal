// R4 T524 (FR-010, FR-011, FR-014, FR-016): guardar un horario 15 minutos, y vencer lo que pasó de su hora.
// Antes de abrir la transacción se pregunta al catálogo y a organizaciones; dentro, con los turnos tomados, se vuelve a
// comprobar todo lo que es de reservas. El cruce, además, lo impide la base.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  type BookableOffer,
  type Booking,
  type BookingInput,
  broken,
  COMMISSION_PERCENT,
  freeUnits,
  HOLD_MINUTES,
  HOLDS_PER_HOUR,
  priceOf,
  type QuoteReason,
  ReservationProblemCode,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { toInstant } from '../schedules/local-time.js';
import { AvailabilityService } from './availability.service.js';
import { assertMayBook, isMember } from './business.js';
import { dbNow, view } from './booking-view.js';
import { PaymentsService } from './payments.service.js';
import { isCrossing, lockPerson, lockResource, lockToBook } from './turns.js';

export const SWEEP_MS = 30_000;
/** Cuántas veces se vuelve a preguntar si algo cambió mientras tanto. */
const ATTEMPTS = 3;

const problem = (status: number, code: string, title: string, current?: unknown, headers?: Record<string, string>) =>
  new ProblemException({ status, code, title, current, ...(headers ? { headers } : {}) });
const taken = () => problem(409, ReservationProblemCode.TAKEN, 'Ese horario ya no está libre');

/** Por qué no se puede, con el código del contrato. */
function refusal(reason: QuoteReason, isSpace: boolean) {
  const code = ReservationProblemCode;
  switch (reason) {
    case 'TAKEN':
      return taken();
    case 'MINIMUM_HOURS':
      return problem(422, code.BELOW_MINIMUM, 'Es menos que el mínimo de horas');
    case 'TOO_SOON':
      return problem(422, code.TOO_SOON, 'Falta menos que la anticipación que pide el negocio');
    case 'TOO_FAR':
      return problem(422, code.TOO_FAR, 'Es demasiado adelante');
    case 'QUANTITY':
      return isSpace
        ? problem(422, code.OVER_CAPACITY, 'Son más personas de las que caben')
        : problem(422, code.OUT_OF_STOCK, 'Son más de las que se ofrecen');
    default:
      return problem(422, code.OUT_OF_SCHEDULE, 'Está fuera del horario de atención');
  }
}

/**
 * Vence lo guardado de un recurso que pasó de su hora. Con el turno del recurso ya tomado. Lo que se está pagando no: antes
 * hay que saber cómo quedó (payments.service.ts).
 */
export async function expireOverdue(tx: PrismaTx, resourceId: string, at: Date): Promise<number> {
  const rows = await tx.booking.updateManyAndReturn({
    where: { resourceId, status: 'HELD', payingSince: null, expiresAt: { lte: at } },
    data: { status: 'EXPIRED' },
    select: { id: true },
  });
  if (rows.length > 0) {
    await tx.bookingHistory.createMany({ data: rows.map((r) => ({ bookingId: r.id, status: 'EXPIRED' })) });
  }
  return rows.length;
}

/** Suelta lo guardado porque la persona eligió otra cosa (o porque ya había vencido). */
async function release(tx: PrismaTx, bookingId: string, expiresAt: Date, at: Date): Promise<void> {
  const { count } = await tx.booking.updateMany({
    where: { id: bookingId, status: 'HELD' },
    data: { status: 'EXPIRED', expiresAt: expiresAt < at ? expiresAt : at },
  });
  // Si ya había pasado su hora, no la soltó la persona: venció.
  const by = expiresAt > at ? 'PERSON' : 'SYSTEM';
  if (count > 0) await tx.bookingHistory.create({ data: { bookingId, status: 'EXPIRED', by } });
}

@Injectable()
export class HoldsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly catalog: CatalogClient,
    private readonly organizations: OrganizationsClient,
    private readonly payments: PaymentsService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.sweep().catch((error: unknown) => {
        this.logger.warn({ reason: error instanceof Error ? error.name : 'desconocido' }, 'no se pudo vencer lo guardado');
      });
    }, SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Lo que ya no cuenta como apartado aunque nadie lo haya pedido encima. */
  async sweep(): Promise<void> {
    const due = await this.prisma.$queryRaw<Array<{ resourceId: string }>>`
      SELECT DISTINCT recurso_id AS "resourceId" FROM reservas.reserva
       WHERE estado = 'HELD' AND pago_desde IS NULL AND vence_en <= clock_timestamp() LIMIT 200`;
    for (const { resourceId } of due) {
      await this.prisma.$transaction(async (tx) => {
        await lockResource(tx, resourceId);
        await expireOverdue(tx, resourceId, await dbNow(tx));
      });
    }
    await this.complete();
    // Y lo que se estaba pagando y se quedó sin respuesta.
    await this.payments.sweep();
  }

  /**
   * FR-030: lo confirmado que ya terminó pasa a «Completada», anotado con su hora de fin. El cambio es condicionado y
   * salta lo que otra pasada ya tomó: una sola fila en el historial aunque se crucen.
   */
  private async complete(): Promise<void> {
    await this.prisma.$executeRaw`
      WITH terminadas AS (
        UPDATE reservas.reserva SET estado = 'COMPLETED'
         WHERE estado = 'CONFIRMED' AND id IN (
           SELECT id FROM reservas.reserva WHERE estado = 'CONFIRMED' AND fin <= clock_timestamp()
            ORDER BY fin LIMIT 500 FOR UPDATE SKIP LOCKED)
        RETURNING id, fin)
      INSERT INTO reservas.reserva_historial (reserva_id, estado, en) SELECT id, 'COMPLETED', fin FROM terminadas`;
  }

  async hold(session: VerifiedSession, input: BookingInput): Promise<Booking> {
    if (session.accountType !== 'CUSTOMER') {
      throw problem(403, ReservationProblemCode.INTERNAL_ACCOUNT, 'Las cuentas internas no reservan');
    }
    const userId = session.userId;
    // Antes de comprobar nada: repetir un envío sin respuesta dice cómo quedó, aunque hoy ya no se pudiera.
    const before = await this.repeated(this.prisma, userId, input);
    if (before) {
      // Lo del negocio solo se ve mientras siga en él.
      const company = before.onBehalfOfCompanyId;
      if (company && !isMember((await this.organizations.booker({ userId })).memberships, company)) {
        throw Problems.notFound();
      }
      return before;
    }
    const requester = input.onBehalfOfCompanyId?.toLowerCase();

    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const asked = await dbNow(this.prisma);
      const offer = await this.catalog.bookable(input.offerId);
      if (!offer) throw problem(422, ReservationProblemCode.NOT_BOOKABLE, 'Esta oferta ya no se puede reservar');
      const booker = await this.organizations.booker({
        userId,
        offeringCompanyId: offer.companyId,
        ...(requester ? { onBehalfOfCompanyId: requester } : {}),
      });
      if (booker.offering.role !== null) {
        throw problem(403, ReservationProblemCode.OWN_COMPANY, 'No se reserva lo del propio negocio');
      }
      let onBehalfOf: string | undefined;
      if (requester) {
        assertMayBook(booker);
        onBehalfOf = (await this.catalog.businessNames([requester])).get(requester);
        if (!onBehalfOf) {
          throw problem(422, ReservationProblemCode.PUBLIC_NAME_REQUIRED, 'El negocio necesita un nombre público');
        }
      }
      const price = priceOf({
        price: offer.price,
        discount: offer.discount,
        units: offer.isSpace ? 1 : input.quantity,
        from: input.from,
        to: input.to,
      });
      if (price.total !== input.expectedTotal) throw await this.priceChanged(userId, offer, input, price);
      try {
        const saved = await this.save(userId, offer, input, price, asked);
        if (saved) return onBehalfOf ? { ...saved, onBehalfOf } : saved;
      } catch (error) {
        if (isCrossing(error)) throw taken();
        throw error;
      }
    }
    // Sigue cambiando: que lo intente en un momento.
    throw Problems.unavailable();
  }

  private async priceChanged(
    userId: string,
    offer: BookableOffer,
    input: BookingInput,
    price: ReturnType<typeof priceOf>,
  ) {
    // Lo que la persona tiene guardado no le estorba: se suelta al guardar lo nuevo.
    const found = await this.ask(offer, input, this.prisma, null, userId);
    const reason = broken(this.bookable(offer), found.schedule, input.from, input.to, input.quantity);
    return problem(409, ReservationProblemCode.PRICE_CHANGED, 'El total cambió desde que lo viste', {
      ...price,
      currency: 'USD',
      available: !reason,
      ...(reason ? { reason } : {}),
    });
  }

  private bookable({ minimumHours, isSpace, unitIds, total }: BookableOffer) {
    return { minimumHours, isSpace, total, unitIds: new Set(unitIds) };
  }

  private async ask(
    { resourceId, companyId, timeZone }: BookableOffer,
    { from, to }: BookingInput,
    db: PrismaService | PrismaTx,
    at: Date | null,
    holder?: string,
  ) {
    const { resources, gaps } = await this.availability.read(
      { resources: [{ resourceId, companyId, timeZone }], from, to },
      db,
      at,
      holder,
    );
    return { schedule: resources[0]!, gap: gaps[0]! };
  }

  /** `null` si algo cambió mientras se preguntaba a los otros servicios: hay que volver a preguntar. */
  private save(
    userId: string,
    offer: BookableOffer,
    input: BookingInput,
    price: ReturnType<typeof priceOf>,
    asked: Date,
  ): Promise<Booking | null> {
    const { resourceId, companyId, establishmentId, timeZone } = offer;
    return this.prisma.$transaction(async (tx) => {
      await lockPerson(tx, userId);
      // Lo que tenga guardado: con su turno tomado, solo puede cambiar porque venza.
      const previous = await tx.booking.findFirst({ where: { userId, status: 'HELD' } });
      await lockToBook(tx, {
        companyId,
        establishmentId,
        resourceIds: previous ? [resourceId, previous.resourceId] : [resourceId],
      });
      const meanwhile = await this.repeated(tx, userId, input);
      if (meanwhile) return meanwhile;
      const now = await dbNow(tx);
      const changed = await tx.control.count({
        where: {
          scopeId: { in: [resourceId, establishmentId, companyId] },
          // Vedado en algún momento desde que se preguntó, o cambiado desde entonces.
          OR: [{ closedUntil: { gt: asked } }, { changedAt: { gte: asked } }],
        },
      });
      if (changed > 0) return null;

      const startsAt = toInstant(input.from, timeZone);
      const endsAt = toInstant(input.to, timeZone);
      const requesterCompanyId = input.onBehalfOfCompanyId?.toLowerCase() ?? null;
      // Pedir otra vez lo que ya tiene no le reinicia los 15 minutos. Si el total cambió, es otra cosa: se guarda con el
      // que acaba de ver.
      if (
        previous &&
        (previous.payingSince || previous.expiresAt! > now) &&
        previous.offerId === offer.offerId &&
        previous.requesterCompanyId === requesterCompanyId &&
        previous.quantity === input.quantity &&
        previous.total.toFixed(2) === price.total &&
        previous.startsAt.getTime() === startsAt.getTime() &&
        previous.endsAt.getTime() === endsAt.getTime()
      ) {
        return view(previous, now);
      }
      // Lo que se está pagando no se suelta: primero hay que saber si se cobró.
      if (previous?.payingSince) {
        throw problem(409, ReservationProblemCode.PAYMENT_IN_PROGRESS, 'Tu horario anterior se está pagando');
      }
      await this.withinLimit(tx, userId, now);
      // Se suelta antes de comprobar, así lo nuevo puede pisar lo suyo. Si lo nuevo no se consigue, la transacción se
      // deshace y el anterior sigue guardado con su tiempo.
      if (previous) await release(tx, previous.id, previous.expiresAt!, now);
      await expireOverdue(tx, resourceId, now);

      const { schedule, gap } = await this.ask(offer, input, tx, now);
      const bookable = this.bookable(offer);
      const reason = broken(bookable, schedule, input.from, input.to, input.quantity);
      if (reason) throw refusal(reason, offer.isSpace);
      // Las primeras libres, las mismas de principio a fin.
      const units = freeUnits(schedule, bookable, input.from, input.to).slice(0, offer.isSpace ? 1 : input.quantity);

      const row = await tx.booking.create({
        data: {
          id: input.id,
          resourceId,
          offerId: offer.offerId,
          companyId,
          establishmentId,
          userId,
          requesterCompanyId,
          status: 'HELD',
          title: offer.title,
          startsAt,
          endsAt,
          quantity: input.quantity,
          hourlyPrice: offer.price,
          ...(offer.discount ? { discount: offer.discount } : {}),
          total: price.total,
          breakdown: price.breakdown,
          currency: 'USD',
          commissionPercent: COMMISSION_PERCENT,
          cancellation: offer.cancellation,
          conditions: offer.conditions,
          gapMinutes: gap,
          country: offer.country,
          timeZone,
          createdAt: now,
          // Los 15 minutos son del reloj de la base.
          expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
        },
      });
      const until = new Date(endsAt.getTime() + gap * 60_000);
      await tx.$executeRaw`
        INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
        SELECT ${row.id}::uuid, ${resourceId}::uuid, unit,
               tstzrange(${startsAt.toISOString()}::timestamptz, ${until.toISOString()}::timestamptz)
          FROM unnest(${units}::uuid[]) AS unit`;
      await tx.bookingHistory.create({ data: { bookingId: row.id, status: 'HELD', by: 'PERSON' } });
      return view(row, now);
    });
  }

  /** Máximo 10 en la última hora, con el reloj de la base. Solo cuenta lo que llegó a guardarse. */
  private async withinLimit(tx: PrismaTx, userId: string, now: Date): Promise<void> {
    const tenth = await tx.booking.findFirst({
      where: { userId, createdAt: { gt: new Date(now.getTime() - 3600_000) } },
      orderBy: { createdAt: 'desc' },
      skip: HOLDS_PER_HOUR - 1,
      select: { createdAt: true },
    });
    if (!tenth) return;
    const retryAfterSeconds = Math.max(1, Math.ceil((tenth.createdAt.getTime() + 3600_000 - now.getTime()) / 1000));
    throw problem(
      429,
      ReservationProblemCode.HOLD_LIMIT,
      'Ya guardaste 10 horarios en esta hora',
      { retryAfterSeconds },
      { 'Retry-After': String(retryAfterSeconds) },
    );
  }

  /** La reserva ya guardada con ese id, si es la misma que se pide; de otra persona, no existe. */
  private async repeated(db: PrismaService | PrismaTx, userId: string, input: BookingInput): Promise<Booking | null> {
    const row = await db.booking.findUnique({ where: { id: input.id } });
    if (!row) return null;
    if (row.userId !== userId) throw Problems.notFound();
    const same =
      row.offerId === input.offerId.toLowerCase() &&
      row.requesterCompanyId === (input.onBehalfOfCompanyId?.toLowerCase() ?? null) &&
      row.quantity === input.quantity &&
      row.total.toFixed(2) === input.expectedTotal &&
      row.startsAt.getTime() === toInstant(input.from, row.timeZone).getTime() &&
      row.endsAt.getTime() === toInstant(input.to, row.timeZone).getTime();
    if (!same) throw problem(409, ReservationProblemCode.BOOKING_MISMATCH, 'Ese envío ya se guardó con otros datos');
    return view(row, await dbNow(db));
  }
}
