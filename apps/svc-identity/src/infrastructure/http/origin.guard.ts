// T026: comprobación del encabezado Origin en toda operación que cambia datos (research.md §5).
// La lógica vive en @spaceglobal/service-kit (R2 T105); aquí solo se le pasan los orígenes de este servicio.
import { Inject, Injectable } from '@nestjs/common';
import { BaseOriginGuard } from '@spaceglobal/service-kit';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';

export { isOriginAllowed } from '@spaceglobal/service-kit';

@Injectable()
export class OriginGuard extends BaseOriginGuard {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super(config.allowedOrigins);
  }
}
