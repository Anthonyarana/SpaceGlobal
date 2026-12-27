// Comprobación del encabezado Origin en toda operación que cambia datos (R1 research.md §5). La lógica vive en
// @spaceglobal/service-kit; aquí solo se le pasan los orígenes de este servicio.
import { Inject, Injectable } from '@nestjs/common';
import { BaseOriginGuard } from '@spaceglobal/service-kit';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';

@Injectable()
export class OriginGuard extends BaseOriginGuard {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super(config.allowedOrigins);
  }
}
