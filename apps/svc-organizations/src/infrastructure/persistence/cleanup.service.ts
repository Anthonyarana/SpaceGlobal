// R2 T216: limpieza diaria de los contadores vencidos (research.md §8), como la de svc-identity (T076).
// - intento_limitado: los límites miran las últimas 24 horas; un intento más antiguo ya no cuenta.
// - limite_origen: una ventana terminada ya no limita nada.
// - registro_actividad no se toca: es la auditoría, y el rol del servicio ni siquiera puede borrar en ella.
// Se ejecuta un minuto después de arrancar y luego cada 24 horas. Si falla, se registra y se reintenta.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { type Clock, CLOCK, LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { INVITATION_LIMIT } from '../../config/config.js';
import { PrismaService } from './prisma.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  #first: ReturnType<typeof setTimeout> | undefined;
  #interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  get isScheduled(): boolean {
    return this.#first !== undefined || this.#interval !== undefined;
  }

  onApplicationBootstrap(): void {
    this.#first = setTimeout(() => {
      this.#first = undefined;
      void this.safeRun();
      this.#interval = setInterval(() => void this.safeRun(), DAY_MS);
      this.#interval.unref();
    }, FIRST_RUN_DELAY_MS);
    this.#first.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.#first);
    clearInterval(this.#interval);
    this.#first = undefined;
    this.#interval = undefined;
  }

  /** Devuelve cuántas filas borró de cada tabla. */
  async runOnce(): Promise<{ attempts: number; originLimits: number }> {
    const now = this.clock.now().getTime();
    const [attempts, origins] = await this.prisma.$transaction([
      this.prisma.limitedAttempt.deleteMany({ where: { occurredAt: { lte: new Date(now - DAY_MS) } } }),
      this.prisma.originLimit.deleteMany({
        where: { windowStart: { lte: new Date(now - INVITATION_LIMIT.windowSeconds * 1000) } },
      }),
    ]);
    return { attempts: attempts.count, originLimits: origins.count };
  }

  private async safeRun(): Promise<void> {
    try {
      const removed = await this.runOnce();
      this.logger.info({ event: 'limpieza_limites', ...removed }, 'Limpieza de límites vencidos');
    } catch (error) {
      this.logger.error({ event: 'limpieza_limites_fallida', err: error }, 'No se pudo limpiar los límites vencidos');
    }
  }
}
