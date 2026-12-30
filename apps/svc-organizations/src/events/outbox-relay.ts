// R4 T560 (FR-025; plan §5): publica cada 2 s en Redis Streams lo que está en `evento_outbox`. Se anota como enviado
// después de publicarlo: puede salir repetido, nunca perderse. Quien consume descarta repetidos.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ORGANIZATIONS_STREAM } from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { connectEvents } from './redis.js';

export const RELAY_MS = 2000;
/** El Stream no crece sin fin: lo más viejo se recorta, y para lo perdido está el repaso. */
const STREAM_LENGTH = 10_000;

@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private redis: Redis | undefined;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    if (!this.config.events) return;
    this.redis = connectEvents(this.config.events, this.logger);
    this.timer = setInterval(() => void this.publish(), RELAY_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
    this.redis?.disconnect();
  }

  /** Una pasada. Nunca falla: lo que no salió, sale en la siguiente. */
  publish(): Promise<void> {
    this.running ??= this.send()
      .catch((error: unknown) => {
        this.logger.warn({ reason: error instanceof Error ? error.name : 'desconocido' }, 'no se pudo publicar un aviso');
      })
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async send(): Promise<void> {
    if (this.redis?.status !== 'ready') return;
    const pending = await this.prisma.outboxEvent.findMany({
      where: { sentAt: null },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      take: 100,
    });
    for (const { id, type, version, occurredAt, data } of pending) {
      const event = { eventId: id, type, version, occurredAt: occurredAt.toISOString(), data };
      await this.redis.xadd(ORGANIZATIONS_STREAM, 'MAXLEN', '~', STREAM_LENGTH, '*', 'event', JSON.stringify(event));
      await this.prisma.outboxEvent.update({ where: { id }, data: { sentAt: new Date() } });
    }
  }
}
