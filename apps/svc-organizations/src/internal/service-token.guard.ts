// R3 T405: solo entra svc-catalog, con su token.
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
