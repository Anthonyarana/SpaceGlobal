// T026: comprobación del encabezado Origin en toda operación que cambia datos (research.md §5).
// La lógica vive en @spaceglobal/service-kit (R2 T105); aquí solo se le pasan los orígenes de este servicio.
import { type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { BaseOriginGuard } from '@spaceglobal/service-kit';
import { isInternalRequest } from '../../internal/internal-listener.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';

export { isOriginAllowed } from '@spaceglobal/service-kit';

@Injectable()
export class OriginGuard extends BaseOriginGuard {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super(config.allowedOrigins);
  }

  // La API interna no usa cookies: la llama otro servicio con su token, sin navegador ni Origin.
  override canActivate(context: ExecutionContext): boolean {
    return isInternalRequest(context.switchToHttp().getRequest()) || super.canActivate(context);
  }
}
