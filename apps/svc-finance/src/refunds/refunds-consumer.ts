// R4 T561 (FR-025): escucha en Redis Streams las devoluciones que anota reservas. Lo que llega con finanzas apagada se
// lee al volver y lo que no se pudo aplicar queda pendiente. Lo procesado se quita del Stream, que así no crece.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { refundDueSchema, RESERVATIONS_STREAM } from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { connectEvents } from '../events/redis.js';
import { RefundsService } from './refunds.service.js';

export const GROUP = 'svc-finance';
/** Hay una sola instancia: al volver a arrancar, lee lo que dejó pendiente. */
const CONSUMER = 'finanzas';
const BLOCK_MS = 2000;
const RETRY_MS = 1000;

type Entries = Array<[string, Array<[string, string[] | null]>]> | null;

@Injectable()
export class RefundsConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private redis: Redis | undefined;
  private listening: Promise<void> | undefined;
  private stopped = false;
  private wake: (() => void) | undefined;

  constructor(
    private readonly refunds: RefundsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.events) return;
    this.redis = connectEvents(this.config.events, this.logger);
    this.listening = this.listen(this.redis);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    this.wake?.();
    // Corta la lectura que esté esperando.
    this.redis?.disconnect();
    await this.listening;
  }

  private async listen(redis: Redis): Promise<void> {
    let ready = false;
    while (!this.stopped) {
      try {
        if (!ready) {
          await this.group(redis);
          ready = true;
        }
        // Primero lo que quedó sin terminar; después, lo nuevo.
        await this.handle(redis, await this.read(redis, '0'));
        await this.handle(redis, await this.read(redis, '>'));
      } catch (error) {
        ready = false;
        if (this.stopped) return;
        this.logger.debug(
          { reason: error instanceof Error ? error.name : 'desconocido' },
          'no se pudieron leer avisos',
        );
        await this.pause();
      }
    }
  }

  private async group(redis: Redis): Promise<void> {
    try {
      await redis.xgroup('CREATE', RESERVATIONS_STREAM, GROUP, '0', 'MKSTREAM');
    } catch (error) {
      if (!(error instanceof Error && error.message.startsWith('BUSYGROUP'))) throw error;
    }
  }

  private read(redis: Redis, from: '0' | '>'): Promise<Entries> {
    // Con `>` espera hasta que llegue algo; con `0` responde enseguida.
    const args = ['COUNT', 50, ...(from === '>' ? ['BLOCK', BLOCK_MS] : []), 'STREAMS', RESERVATIONS_STREAM, from];
    return redis.call('XREADGROUP', 'GROUP', GROUP, CONSUMER, ...args) as Promise<Entries>;
  }

  private async handle(redis: Redis, entries: Entries): Promise<void> {
    for (const [, messages] of entries ?? []) {
      for (const [id, fields] of messages) {
        const event = refundDueSchema.safeParse(parse(fields));
        if (!event.success) this.logger.warn({ id }, 'aviso que no se entiende: se descarta');
        // Si falla, queda pendiente. Sin cobro no se devuelve; reservas lo sigue pidiendo por la ruta y lo registra.
        else if (!(await this.refunds.refund(event.data.data.bookingId, event.data.data.reason))) {
          this.logger.error({ bookingId: event.data.data.bookingId }, 'devolución sin un cobro aprobado');
        }
        await redis.xack(RESERVATIONS_STREAM, GROUP, id);
        await redis.xdel(RESERVATIONS_STREAM, id);
      }
    }
  }

  private pause(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, RETRY_MS);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
}

function parse(fields: string[] | null): unknown {
  const at = fields?.indexOf('event') ?? -1;
  try {
    return at < 0 ? null : (JSON.parse(fields![at + 1]!) as unknown);
  } catch {
    return null;
  }
}
