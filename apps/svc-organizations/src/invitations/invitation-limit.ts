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
import { APP_CONFIG, type AppConfig, INVITATION_LIMIT } from '../config/config.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

@Injectable()
export class InvitationLimitGuard implements CanActivate {
  private readonly limit: OriginLimitService<'VER_INVITACION'>;
  private readonly fingerprint: (ip: string) => Uint8Array<ArrayBuffer>;
  /** Orígenes ya anotados en la ventana actual. Se vacía al cambiar de ventana. */
  private noted = { window: 0, origins: new Set<string>() };

  constructor(
    prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly activity: ActivityService,
  ) {
    this.fingerprint = (ip) => toBytes(hmacSha256(config.originKey, ip));
    this.limit = new OriginLimitService(prisma, { origin: this.fingerprint }, clock, {
      schema: 'organizacion',
      rules: { VER_INVITACION: { ...INVITATION_LIMIT, max: config.invitationLimitMax ?? INVITATION_LIMIT.max } },
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const { ip } = clientInfo(http.getRequest<Request>());
    const decision = await this.limit.consume('VER_INVITACION', ip);
    if (decision.allowed) return true;
    if (this.firstInWindow(ip ?? '')) await this.activity.record({ type: 'LIMITE_ALCANZADO', reason: 'VER_INVITACION' });
    throw Problems.tooManyRequests(decision.retryAfterSeconds);
  }

  /**
   * La actividad no se borra y aquí no hace falta cuenta: anotar cada rechazo dejaría que cualquiera llenara la base.
   * Se anota una vez por origen y ventana.
   */
  private firstInWindow(ip: string): boolean {
    const window = Math.floor(this.clock.now().getTime() / (INVITATION_LIMIT.windowSeconds * 1000));
    if (this.noted.window !== window) this.noted = { window, origins: new Set() };
    const origin = Buffer.from(this.fingerprint(ip)).toString('base64');
    if (this.noted.origins.has(origin)) return false;
    this.noted.origins.add(origin);
    return true;
  }
}
