// R2 T172: 5 intentos en las últimas 24 horas por cuenta y acción (FR-041, FR-042). El candado evita que envíos
// simultáneos de la misma persona pasen todos la cuenta antes de anotarse.
import { Inject, Injectable } from '@nestjs/common';
import { type Clock, CLOCK, Problems } from '@spaceglobal/service-kit';
import { ActivityService } from '../activity/activity.service.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

export type LimitedAction = 'REGISTRO_EMPRESA' | 'CORRECCION_RUC' | 'CARGA_DOCUMENTO';
export const MAX_ATTEMPTS = 5;
/** Cargas de documentos en 24 horas: alcanza para corregir varias veces (spec 003, FR-024). */
export const MAX_DOCUMENT_UPLOADS = 30;
const LIMITS: Record<LimitedAction, number> = {
  REGISTRO_EMPRESA: MAX_ATTEMPTS,
  CORRECCION_RUC: MAX_ATTEMPTS,
  CARGA_DOCUMENTO: MAX_DOCUMENT_UPLOADS,
};
const WINDOW_MS = 24 * 3600 * 1000;

@Injectable()
export class AttemptLimitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Anota un intento, o responde 429 con los segundos que faltan. Se confirma aunque la operación falle después. */
  async consume(userId: string, action: LimitedAction): Promise<void> {
    const waitSeconds = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:${action}`}, 0))`;
      const now = this.clock.now();
      const recent = await tx.limitedAttempt.findMany({
        where: { userId, action, occurredAt: { gt: new Date(now.getTime() - WINDOW_MS) } },
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
      });
      const oldest = recent[recent.length - LIMITS[action]];
      if (oldest) return Math.ceil((oldest.occurredAt.getTime() + WINDOW_MS - now.getTime()) / 1000);
      await tx.limitedAttempt.create({ data: { userId, action, occurredAt: now } });
      return null;
    });
    if (waitSeconds === null) return;
    await this.activity.record({ type: 'LIMITE_ALCANZADO', actorUserId: userId, reason: action });
    throw Problems.tooManyRequests(waitSeconds);
  }
}
