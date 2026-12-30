// R4 T561 (FR-013, FR-025): entrega a finanzas las devoluciones anotadas en `evento_outbox`, también las de antes de esta
// fase. Cada 2 s se publican en Redis Streams. Lo que a los 20 s no está confirmado se pide por la ruta interna: así
// llega aunque Redis esté caído o lo pierda. Finanzas devuelve una sola vez, así que repetir no hace nada.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { REFUND_DUE, type RefundReason, RESERVATIONS_STREAM } from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { dbNow } from '../booking/booking-view.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { connectEvents } from '../events/redis.js';
import { FinanceClient } from '../finance-client/finance-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

export const RELAY_MS = 2000;
export const REFUND_REVIEW_MS = 30_000;
/** Lo que se le da al camino de Redis antes de pedirlo directamente. */
const GRACE_MS = 20_000;
/** Lo que dura como mucho un repaso; lo que falte, en el siguiente. */
const BUDGET_MS = 20_000;
const PAGE = 100;

@Injectable()
export class RefundsRelay implements OnModuleInit, OnModuleDestroy {
  private redis: Redis | undefined;
  private timers: NodeJS.Timeout[] = [];
  private publishing: Promise<void> | undefined;
  private reviewing: Promise<void> | undefined;
  /** Por dónde va el repaso: así una que falla no tapa a las demás. */
  private after: string | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    if (this.config.events) this.redis = connectEvents(this.config.events, this.logger);
    this.timers = [
      setInterval(() => void this.publish(), RELAY_MS),
      setInterval(() => void this.review(), REFUND_REVIEW_MS),
    ];
    for (const timer of this.timers) timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    for (const timer of this.timers) clearInterval(timer);
    await Promise.all([this.publishing, this.reviewing]);
    this.redis?.disconnect();
  }

  /** Una pasada. Nunca falla: lo que no salió, sale en la siguiente. */
  publish(): Promise<void> {
    this.publishing ??= this.send()
      .catch((error: unknown) => this.warn(error, 'no se pudo publicar una devolución'))
      .finally(() => {
        this.publishing = undefined;
      });
    return this.publishing;
  }

  /** Pide a finanzas las que no están confirmadas. Nunca falla. */
  review(): Promise<void> {
    this.reviewing ??= this.confirm()
      .catch((error: unknown) => this.warn(error, 'no se pudo repasar las devoluciones'))
      .finally(() => {
        this.reviewing = undefined;
      });
    return this.reviewing;
  }

  private async send(): Promise<void> {
    while (this.redis?.status === 'ready' && !this.stopped) {
      const pending = await this.prisma.outboxEvent.findMany({
        where: { type: REFUND_DUE, sentAt: null, confirmedAt: null },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
        take: PAGE,
      });
      for (const { id, type, version, occurredAt, data } of pending) {
        const event = { eventId: id, type, version, occurredAt: occurredAt.toISOString(), data };
        // Sin recorte: finanzas quita cada uno al procesarlo.
        await this.redis.xadd(RESERVATIONS_STREAM, '*', 'event', JSON.stringify(event));
        await this.prisma.outboxEvent.update({ where: { id }, data: { sentAt: new Date() } });
      }
      if (pending.length < PAGE) return;
    }
  }

  private async confirm(): Promise<void> {
    const until = Date.now() + BUDGET_MS;
    const limit = new Date((await dbNow(this.prisma)).getTime() - GRACE_MS);
    while (!this.stopped && Date.now() < until) {
      const pending = await this.prisma.outboxEvent.findMany({
        where: {
          type: REFUND_DUE,
          confirmedAt: null,
          occurredAt: { lt: limit },
          OR: [{ sentAt: null }, { sentAt: { lt: limit } }],
          ...(this.after ? { id: { gt: this.after } } : {}),
        },
        orderBy: { id: 'asc' },
        take: PAGE,
      });
      for (const { id, bookingId, data } of pending) {
        // Si finanzas no responde, se corta aquí y se sigue en el próximo repaso.
        const refunded = await this.finance.refund(bookingId, (data as { reason: RefundReason }).reason);
        if (refunded) await this.prisma.outboxEvent.update({ where: { id }, data: { confirmedAt: new Date() } });
        else this.logger.error({ bookingId }, 'devolución sin un cobro en finanzas');
        this.after = id;
      }
      if (pending.length < PAGE) {
        this.after = undefined;
        return;
      }
    }
  }

  private warn(error: unknown, message: string): void {
    this.logger.warn({ reason: error instanceof Error ? error.name : 'desconocido' }, message);
  }
}
