// R2 T206: 30 consultas de enlaces cada 15 minutos por origen, compartidas entre ver, aceptar y rechazar (FR-024;
// research.md §8). La dirección de red solo se guarda como huella con clave.
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import {
  clientInfo,
  type Clock,
  CLOCK,
  hmacSha256,
  OriginLimitService,
  Problems,
  toBytes,
} from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { ActivityService } from '../activity/activity.service.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

export const INVITATION_LIMIT = { max: 30, windowSeconds: 15 * 60 };

@Injectable()
export class InvitationLimitGuard implements CanActivate {
  private readonly limit: OriginLimitService<'VER_INVITACION'>;

  constructor(
    prisma: PrismaService,
    @Inject(CLOCK) clock: Clock,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly activity: ActivityService,
  ) {
    const fingerprinter = { origin: (ip: string) => toBytes(hmacSha256(config.originKey, ip)) };
    this.limit = new OriginLimitService(prisma, fingerprinter, clock, {
      schema: 'organizacion',
      rules: { VER_INVITACION: INVITATION_LIMIT },
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const decision = await this.limit.consume('VER_INVITACION', clientInfo(http.getRequest<Request>()).ip);
    if (decision.allowed) return true;
    await this.activity.record({ type: 'LIMITE_ALCANZADO', reason: 'VER_INVITACION' });
    throw Problems.tooManyRequests(decision.retryAfterSeconds);
  }
}
