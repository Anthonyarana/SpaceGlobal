// T076: limpieza diaria de los contadores vencidos (data-model.md, "Limpieza"; FR-017, FR-031).
// limite_origen y limite_cuenta guardan una fila por ventana de tiempo. Cuando la ventana termina, la fila ya no
// limita nada: se borra para que las tablas no crezcan sin fin. Las ventanas vigentes no se tocan.
// - Se ejecuta poco después de arrancar y luego cada 24 horas. El temporizador no impide que el proceso termine
//   (unref) y se detiene al cerrar el servicio.
// - Si falla (p. ej. la base no responde), se registra y se reintenta en la siguiente vuelta: no tumba el servicio.
// - Con varias instancias, cada una ejecuta la misma limpieza: es idempotente, así que solo repite trabajo.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Logger } from 'pino';
import { ACCOUNT_LIMITS } from '../../accounts/account-limit.service.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { type Clock, CLOCK } from '../clock.js';
import { LOGGER } from '../logging/logger.js';
import { PrismaService } from './prisma.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;
/** R2B: una activación vencida se conserva 30 días y después se borra. */
const ACTIVATION_RETENTION_MS = 30 * DAY_MS;

export interface CleanupResult {
  originLimits: number;
  accountLimits: number;
}

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  readonly intervalMs = DAY_MS;
  #first: ReturnType<typeof setTimeout> | undefined;
  #interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'originLimits'>,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  get isScheduled(): boolean {
    return this.#first !== undefined || this.#interval !== undefined;
  }

  onApplicationBootstrap(): void {
    this.#first = setTimeout(() => {
      this.#first = undefined;
      void this.safeRun();
      this.#interval = setInterval(() => void this.safeRun(), this.intervalMs);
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

  /** Borra las filas cuya ventana ya terminó: ventana_inicio + duración <= ahora. Devuelve cuántas borró. */
  async runOnce(): Promise<CleanupResult> {
    const now = this.clock.now();
    const before = (seconds: number) => new Date(now.getTime() - seconds * 1000);
    const { registration, failedLogin, activation } = this.config.originLimits;
    const [registro, accesoFallido, activacion, cambioCorreo] = await this.prisma.$transaction([
      this.prisma.originLimit.deleteMany({
        where: { action: 'REGISTRO', windowStart: { lte: before(registration.windowSeconds) } },
      }),
      this.prisma.originLimit.deleteMany({
        where: { action: 'ACCESO_FALLIDO', windowStart: { lte: before(failedLogin.windowSeconds) } },
      }),
      this.prisma.originLimit.deleteMany({
        where: { action: 'ACTIVACION', windowStart: { lte: before(activation.windowSeconds) } },
      }),
      this.prisma.accountLimit.deleteMany({
        where: { action: 'CAMBIO_CORREO', windowStart: { lte: before(ACCOUNT_LIMITS.CAMBIO_CORREO.windowSeconds) } },
      }),
    ]);
    return { originLimits: registro.count + accesoFallido.count + activacion.count, accountLimits: cambioCorreo.count };
  }

  /** R2B: borra las activaciones que vencieron hace más de 30 días. Devuelve cuántas borró. */
  async removeOldActivations(): Promise<number> {
    const limit = new Date(this.clock.now().getTime() - ACTIVATION_RETENTION_MS);
    const { count } = await this.prisma.accountActivation.deleteMany({ where: { expiresAt: { lte: limit } } });
    return count;
  }

  private async safeRun(): Promise<void> {
    try {
      const removed = { ...(await this.runOnce()), activations: await this.removeOldActivations() };
      this.logger.info({ event: 'limpieza_limites', ...removed }, 'Limpieza de límites vencidos');
    } catch (error) {
      this.logger.error({ event: 'limpieza_limites_fallida', err: error }, 'No se pudo limpiar los límites vencidos');
    }
  }
}
