// R4 T541: a los cobros solo entra svc-reservations, con su token y por la red interna.
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { serviceCallers } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

@Injectable()
export class ReservationsCallerGuard implements CanActivate {
  private readonly identify: (req: Request) => 'reservations';

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.identify = serviceCallers<'reservations'>({ reservations: config.reservationsCallerToken });
  }

  canActivate(context: ExecutionContext): boolean {
    this.identify(context.switchToHttp().getRequest<Request>());
    return true;
  }
}
