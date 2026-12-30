// R4 6A (FR-010, FR-012, FR-013, FR-015, SC-002; plan §4): pagar y confirmar. El pago es simulado.
//
// 1. En una transacción se anota «pago en curso» con el intento y las condiciones aceptadas: desde ahí el horario no vence
//    ni se suelta.
// 2. Sin transacción abierta se pide el cobro a finanzas, con el monto guardado.
// 3. Aprobado, se vuelve a preguntar al catálogo y se confirma con un cambio condicionado. Si ya no se puede, la
//    devolución queda anotada en la misma transacción.
//
// Hay como máximo un intento sin respuesta por reserva. Si no se sabe cómo quedó, no se dice ni que se pagó ni que falló:
// «comprobar pago» y el barrido preguntan a finanzas y lo terminan.
import { Inject, Injectable } from '@nestjs/common';
import {
  type Booking,
  type ChargeState,
  MAX_REJECTED_PAYMENTS,
  type PaymentInput,
  ReservationProblemCode,
  type Simulation,
} from '@spaceglobal/contracts';
import { LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { UUID } from '../access/resource-access.guard.js';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { FinanceClient } from '../finance-client/finance-client.js';
import type { Booking as Row } from '../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { suspendedSince } from '../suspensions/suspended.js';
import { SuspensionsService } from '../suspensions/suspensions.service.js';
import { assertMayBook, isMember } from './business.js';
import { dbNow, view } from './booking-view.js';
import { lockPerson, lockToBook } from './turns.js';

/** Cuánto se espera una respuesta antes de darla por perdida: bastante más que lo que aguarda la llamada (3 s). */
export const PAYMENT_STALE_MS = 10_000;
/** Cuántas veces se vuelve a mirar si algo cambió mientras se preguntaba. */
const ATTEMPTS = 3;
/** Lo que el barrido dedica a los pagos sin respuesta en cada pasada. */
const SWEEP_BUDGET_MS = 20_000;

const problem = (status: number, code: string, title: string) => new ProblemException({ status, code, title });
const expired = () => problem(409, ReservationProblemCode.EXPIRED, 'El horario guardado venció');
const notBookable = () => problem(409, ReservationProblemCode.NOT_BOOKABLE, 'Esta oferta ya no se puede reservar');
const rejected = () => problem(402, ReservationProblemCode.PAYMENT_REJECTED, 'El pago simulado fue rechazado');
const limit = () => problem(409, ReservationProblemCode.PAYMENT_LIMIT, 'Este horario ya no admite más intentos de pago');
const inProgress = () => problem(409, ReservationProblemCode.PAYMENT_IN_PROGRESS, 'Hay un pago en curso');

const done = (status: string) => status === 'CONFIRMED' || status === 'COMPLETED';

/** El turno de todo lo que toca una reserva: persona, negocio, establecimiento y recurso. */
async function lockBooking(tx: PrismaTx, row: Row): Promise<Row> {
  await lockPerson(tx, row.userId);
  await lockToBook(tx, {
    companyId: row.companyId,
    establishmentId: row.establishmentId,
    resourceIds: [row.resourceId],
  });
  return tx.booking.findUniqueOrThrow({ where: { id: row.id } });
}

/** Vedado en algún momento desde que se preguntó, o cambiado desde entonces (R4 fase 5). */
const changedSince = async (tx: PrismaTx, row: Row, asked: Date) =>
  (await tx.control.count({
    where: {
      scopeId: { in: [row.resourceId, row.establishmentId, row.companyId] },
      OR: [{ closedUntil: { gt: asked } }, { changedAt: { gte: asked } }],
    },
  })) > 0;

/** Guardada → Vencida. Deja de apartar. */
async function expire(tx: PrismaTx, row: Row): Promise<void> {
  const now = await dbNow(tx);
  // Si la suspendieron mientras se pagaba, se anota que se soltó ahora, aunque su tiempo ya hubiera pasado: la pantalla
  // dice que el negocio no está disponible y no que se acabaron los 15 minutos.
  const gone = !!row.payingSince && (await suspendedSince(tx, row));
  const { count } = await tx.booking.updateMany({
    where: { id: row.id, status: 'HELD' },
    data: { status: 'EXPIRED', payingSince: null, expiresAt: !gone && row.expiresAt! < now ? row.expiresAt! : now },
  });
  if (count > 0) await tx.bookingHistory.create({ data: { bookingId: row.id, status: 'EXPIRED' } });
}

/** Se cobró y no se puede confirmar: queda para devolver (RN-013), una sola vez. Lo entrega la fase 9. */
async function refundDue(tx: PrismaTx, bookingId: string, reason: 'BUSINESS_UNAVAILABLE' | 'NOT_CONFIRMABLE') {
  await tx.outboxEvent.createMany({
    data: { type: 'booking.refund-due', version: 1, bookingId, data: { bookingId, reason } },
    skipDuplicates: true,
  });
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogClient,
    private readonly finance: FinanceClient,
    private readonly organizations: OrganizationsClient,
    private readonly suspensions: SuspensionsService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async pay(userId: string, bookingId: string, input: PaymentInput): Promise<Booking> {
    const attemptId = input.attemptId.toLowerCase();
    for (let turn = 0; turn < ATTEMPTS; turn += 1) {
      const row = UUID.test(bookingId)
        ? await this.prisma.booking.findFirst({ where: { id: bookingId, userId } })
        : null;
      if (!row) throw Problems.notFound();
      // A nombre de un negocio (FR-020): quien salió ya no la ve.
      const company = row.requesterCompanyId;
      const booker = company ? await this.organizations.booker({ userId, onBehalfOfCompanyId: company }) : null;
      if (company && !isMember(booker!.memberships, company)) throw Problems.notFound();
      const now = await dbNow(this.prisma);
      // Repetir un pago ya hecho responde lo mismo.
      if (done(row.status)) return view(row, now);
      if (row.status !== 'HELD') throw expired();

      if (row.payingSince) {
        // El mismo intento otra vez: finanzas devuelve lo que ya decidió.
        if (row.paymentAttemptId === attemptId) return this.charge(row, attemptId, input.simulate);
        if (now.getTime() - row.payingSince.getTime() < PAYMENT_STALE_MS) throw inProgress();
        // El anterior se quedó sin respuesta: primero se termina.
        await this.check(row.id);
        continue;
      }
      if (row.expiresAt! <= now) {
        await this.prisma.$transaction(async (tx) => {
          const fresh = await lockBooking(tx, row);
          if (!fresh.payingSince) await expire(tx, fresh);
        });
        continue;
      }

      // FR-013: con 10 rechazados lo guardado no admite más; sigue apartado hasta que venza.
      if (row.rejectedPayments >= MAX_REJECTED_PAYMENTS) throw limit();

      // Sin permiso o con el negocio suspendido no se empieza un cobro; lo que ya se envió se termina arriba.
      if (booker) assertMayBook(booker);

      const asked = await dbNow(this.prisma);
      // FR-012, antes de cobrar: publicada, de un negocio verificado y un establecimiento activo.
      // Ni lo guardado antes de una suspensión, aunque el negocio ya se haya reactivado (FR-025).
      if ((await suspendedSince(this.prisma, row)) || !(await this.catalog.bookable(row.offerId))) {
        // Puede ser una suspensión cuyo aviso no ha llegado: se anota para poder decirlo.
        await this.suspensions.review().catch(() => undefined);
        const released = await this.prisma.$transaction(async (tx) => {
          const fresh = await lockBooking(tx, row);
          if (fresh.status !== 'HELD' || fresh.payingSince) return false;
          await expire(tx, fresh);
          return true;
        });
        if (released) throw notBookable();
        continue;
      }
      if (await this.mark(row, attemptId, asked)) return this.charge(row, attemptId, input.simulate);
    }
    // Sigue cambiando: no se cobró; que lo intente en un momento.
    throw Problems.unavailable();
  }

  /**
   * «Comprobar pago»: pregunta a finanzas por un pago sin respuesta y termina el trabajo. No dice nada: quien llama vuelve
   * a leer. Si todavía no se puede saber, todo sigue como está.
   */
  async check(bookingId: string): Promise<void> {
    try {
      await this.resolve(bookingId);
    } catch (error) {
      // Confirmar pudo terminar en «ya no se puede»: eso ya quedó guardado.
      if (error instanceof ProblemException && error.getStatus() < 500) return;
      this.logger.warn({ reason: error instanceof Error ? error.name : 'desconocido' }, 'no se pudo comprobar un pago');
    }
  }

  /** Los pagos sin respuesta. En orden al azar: uno que falle no retrasa siempre a los demás. */
  async sweep(): Promise<void> {
    const pending = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM reservas.reserva WHERE estado = 'HELD' AND pago_desde IS NOT NULL ORDER BY random() LIMIT 200`;
    const until = Date.now() + SWEEP_BUDGET_MS;
    for (const { id } of pending) {
      if (Date.now() > until) return;
      await this.check(id);
    }
  }

  private async resolve(bookingId: string): Promise<void> {
    const row = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (row?.status !== 'HELD' || !row.payingSince) return;
    const now = await dbNow(this.prisma);
    // Todavía puede estar de camino: solo se actúa si ya se cobró.
    if (now.getTime() - row.payingSince.getTime() < PAYMENT_STALE_MS) {
      if ((await this.finance.state(row.id)) === 'APPROVED') await this.confirm(row.id);
      return;
    }
    // Pasada su hora, antes de soltar se cierra el cobro. Con tiempo aún, se repite el intento pidiendo rechazo: si
    // finanzas ya lo tenía, contesta lo que decidió; si no, queda rechazado y ya no se cobrará aunque llegue.
    const state =
      row.expiresAt! <= now
        ? { status: await this.finance.close(row.id) }
        : await this.finance.charge(this.order(row, row.paymentAttemptId!, 'REJECT'));
    await this.apply(row, row.paymentAttemptId!, state);
  }

  /** Anota el pago en curso, si nada cambió desde que se comprobó la oferta. */
  private mark(row: Row, attemptId: string, asked: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const fresh = await lockBooking(tx, row);
      const now = await dbNow(tx);
      if (fresh.status !== 'HELD' || fresh.payingSince || fresh.expiresAt! <= now) return false;
      if (fresh.rejectedPayments >= MAX_REJECTED_PAYMENTS) return false;
      if (await changedSince(tx, fresh, asked)) return false;
      await tx.booking.update({
        where: { id: fresh.id },
        data: { payingSince: now, paymentAttemptId: attemptId, acceptedConditions: fresh.conditions ?? '', acceptedAt: now },
      });
      return true;
    });
  }

  private order(row: Row, attemptId: string, simulate: Simulation) {
    return {
      attemptId,
      bookingId: row.id,
      // Lo guardado, nunca lo que diga el navegador.
      amount: row.total.toFixed(2),
      currency: 'USD' as const,
      country: row.country,
      timeZone: row.timeZone,
      simulate,
    };
  }

  private async charge(row: Row, attemptId: string, simulate: Simulation): Promise<Booking> {
    const state = await this.finance.charge(this.order(row, attemptId, simulate));
    const confirmed = await this.apply(row, attemptId, state);
    if (confirmed) return confirmed;
    if (state.status !== 'REJECTED') throw expired();
    throw (state.rejections ?? 0) >= MAX_REJECTED_PAYMENTS ? limit() : rejected();
  }

  /** Lo que sigue a una respuesta de finanzas. Devuelve la reserva solo si quedó confirmada. */
  private async apply(row: Row, attemptId: string, { status, rejections }: ChargeState): Promise<Booking | null> {
    if (status === 'APPROVED') return this.confirm(row.id);
    if (status === 'REJECTED') {
      // Sigue guardada y se puede intentar otra vez, salvo que entretanto el negocio se haya suspendido.
      await this.prisma.$transaction(async (tx) => {
        const fresh = await lockBooking(tx, row);
        if (fresh.status !== 'HELD' || fresh.paymentAttemptId !== attemptId) return;
        if (await suspendedSince(tx, fresh)) await expire(tx, fresh);
        // El número lo dice finanzas: repetir un intento no suma.
        else {
          const rejectedPayments = Math.max(fresh.rejectedPayments, rejections ?? 0);
          await tx.booking.update({ where: { id: fresh.id }, data: { payingSince: null, rejectedPayments } });
        }
      });
      return null;
    }
    await this.prisma.$transaction(async (tx) => expire(tx, await lockBooking(tx, row)));
    return null;
  }

  /** Con el cobro aprobado. Vuelve a comprobar FR-012 y respeta los cambios en curso. */
  private async confirm(bookingId: string): Promise<Booking> {
    for (let turn = 0; turn < ATTEMPTS; turn += 1) {
      const row = await this.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (done(row.status)) return view(row, await dbNow(this.prisma));
      // FR-025: desde la suspensión no se confirma, aunque su aviso todavía no haya llegado por Redis. Si organizaciones
      // no responde, el pago sigue en curso y se termina después.
      await this.suspensions.review();
      const asked = await dbNow(this.prisma);
      // Si el catálogo no responde, sale 503 y el pago sigue en curso: se terminará después.
      const offer = row.status === 'HELD' ? await this.catalog.bookable(row.offerId) : null;

      const result = await this.prisma.$transaction(async (tx) => {
        const fresh = await lockBooking(tx, row);
        const now = await dbNow(tx);
        if (done(fresh.status)) return view(fresh, now);
        const suspended = await suspendedSince(tx, fresh);
        if (fresh.status !== 'HELD') {
          await refundDue(tx, fresh.id, suspended ? 'BUSINESS_UNAVAILABLE' : 'NOT_CONFIRMABLE');
          return suspended ? ('NOT_BOOKABLE' as const) : ('EXPIRED' as const);
        }
        if (await changedSince(tx, fresh, asked)) return 'AGAIN' as const;
        if (suspended || !offer) {
          await expire(tx, fresh);
          await refundDue(tx, fresh.id, 'BUSINESS_UNAVAILABLE');
          return 'NOT_BOOKABLE' as const;
        }
        // Se supo del cobro cuando ya había empezado: nadie le dijo que tenía la reserva, así que no se da por usada.
        if (fresh.startsAt <= now) {
          await expire(tx, fresh);
          await refundDue(tx, fresh.id, 'NOT_CONFIRMABLE');
          return 'EXPIRED' as const;
        }
        const { count } = await tx.booking.updateMany({
          where: { id: fresh.id, status: 'HELD' },
          data: { status: 'CONFIRMED', payingSince: null },
        });
        if (count === 0) return 'AGAIN' as const;
        await tx.bookingHistory.create({ data: { bookingId: fresh.id, status: 'CONFIRMED', by: 'PERSON' } });
        return view({ ...fresh, status: 'CONFIRMED', payingSince: null }, now);
      });

      if (result === 'AGAIN') continue;
      if (result === 'EXPIRED') throw expired();
      if (result === 'NOT_BOOKABLE') throw notBookable();
      return result;
    }
    // Hay un cambio del negocio en curso: está cobrado y se confirmará cuando termine.
    throw Problems.unavailable();
  }
}
