// R4 T560 (FR-012, FR-025; plan §5): qué pasa cuando suspenden a un negocio que ofrece. El aviso llega por Redis
// (suspension-consumer.ts) y, por si Redis lo pierde, cada 30 s se pregunta a organizaciones: los dos caminos traen el
// mismo `eventId`, que se anota en la misma transacción que lo que cambia.
//
// Solo toca lo hecho antes de la suspensión: un aviso atrasado no alcanza a lo reservado después de reactivar.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { COMPANY_SUSPENDED } from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { lockCompany } from '../booking/turns.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';

export const REVIEW_MS = 30_000;

export interface Suspension {
  eventId: string;
  companyId: string;
  occurredAt: string;
}

@Injectable()
export class SuspensionsService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  /**
   * El último que trajo el repaso. No avanza con lo que llega por Redis: si uno se perdió, hay que volver a pedirlo.
   * Al arrancar se repasa todo, que son pocos; lo ya aplicado no se repite.
   */
  private last: string | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onApplicationBootstrap(): void {
    const review = () =>
      void this.review().catch((error: unknown) => {
        this.logger.warn({ reason: error instanceof Error ? error.name : 'desconocido' }, 'no se pudo repasar las suspensiones');
      });
    this.timer = setInterval(review, REVIEW_MS);
    this.timer.unref();
    review();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Aplica lo que organizaciones tiene guardado y aquí no se ha visto. */
  async review(): Promise<void> {
    for (;;) {
      const { events, next } = await this.organizations.suspensions(this.last ? { afterEventId: this.last } : {});
      for (const event of events) {
        await this.apply(event);
        this.last = event.eventId;
      }
      if (!next) return;
    }
  }

  /** Una sola vez por aviso. */
  async apply({ eventId, companyId, occurredAt }: Suspension): Promise<void> {
    const at = new Date(occurredAt);
    await this.prisma.$transaction(
      async (tx) => {
        await lockCompany(tx, companyId);
        const { count } = await tx.processedEvent.createMany({
          data: { eventId, type: COMPANY_SUSPENDED, companyId, occurredAt: at },
          skipDuplicates: true,
        });
        if (count === 0) return;
        await this.release(tx, companyId, at);
        await this.annul(tx, companyId, at);
      },
      { timeout: 60_000 },
    );
  }

  /** Lo guardado sin pagar se suelta. Lo que se está pagando lo resuelve payments.service.ts, que no lo confirmará. */
  private async release(tx: PrismaTx, companyId: string, at: Date): Promise<void> {
    const rows = await tx.booking.updateManyAndReturn({
      where: { companyId, status: 'HELD', payingSince: null, createdAt: { lt: at } },
      data: { status: 'EXPIRED' },
      select: { id: true },
    });
    await tx.bookingHistory.createMany({ data: rows.map((r) => ({ bookingId: r.id, status: 'EXPIRED' })) });
  }

  /**
   * Las que no habían empezado al suspender, aunque hayan empezado o terminado mientras el aviso no llegaba. Cada una
   * deja anotada su devolución (RN-013); se entrega en la 9B.
   */
  private async annul(tx: PrismaTx, companyId: string, at: Date): Promise<void> {
    const rows = await tx.booking.updateManyAndReturn({
      where: { companyId, status: { in: ['CONFIRMED', 'COMPLETED'] }, startsAt: { gt: at }, createdAt: { lt: at } },
      data: { status: 'ANNULLED' },
      select: { id: true },
    });
    await tx.bookingHistory.createMany({ data: rows.map((r) => ({ bookingId: r.id, status: 'ANNULLED' })) });
    await tx.outboxEvent.createMany({
      data: rows.map(({ id }) => ({
        type: 'booking.refund-due',
        version: 1,
        bookingId: id,
        data: { bookingId: id, reason: 'BUSINESS_UNAVAILABLE' },
      })),
      skipDuplicates: true,
    });
  }
}
