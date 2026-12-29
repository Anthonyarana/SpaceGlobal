// Cada ruta interna admite a un solo servicio, con su token: svc-catalog (R3 T405) o svc-reservations (R4 T511).
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { serviceCallers } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

@Injectable()
export class CatalogTokenGuard implements CanActivate {
  private readonly identify: (req: Request) => 'catalog';

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.identify = serviceCallers<'catalog'>({ catalog: config.catalogToken });
  }

  canActivate(context: ExecutionContext): boolean {
    this.identify(context.switchToHttp().getRequest<Request>());
    return true;
  }
}

@Injectable()
export class ReservationsTokenGuard implements CanActivate {
  private readonly identify: (req: Request) => 'reservations';

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.identify = serviceCallers<'reservations'>({ reservations: config.reservationsToken });
  }

  canActivate(context: ExecutionContext): boolean {
    this.identify(context.switchToHttp().getRequest<Request>());
    return true;
  }
}
