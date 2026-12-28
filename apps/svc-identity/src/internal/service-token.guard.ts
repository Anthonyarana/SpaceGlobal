// R2 T158 y R3 T405: solo entra quien presenta un token de servicio, y cada token sirve solo para sus rutas. Sin marca,
// una ruta interna es solo de svc-organizations: lo que se programe después queda cerrado al catálogo.
import { type CanActivate, createParamDecorator, type ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { serviceCallers } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ProblemException } from '../infrastructure/http/problem.js';

export type ServiceName = 'organizations' | 'catalog' | 'reservations';
const CALLERS = 'serviceCallers';
/** Qué servicios pueden usar la ruta. */
export const AllowServices = (...names: ServiceName[]) => SetMetadata(CALLERS, names);

type WithCaller = Request & { serviceCaller?: ServiceName };

export const forbiddenService = () =>
  new ProblemException({ status: 403, code: 'SERVICE_TOKEN_INVALID', title: 'No autorizado' });

@Injectable()
export class ServiceTokenGuard implements CanActivate {
  private readonly identify: (req: Request) => ServiceName;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.identify = serviceCallers<ServiceName>({
      organizations: config.organizationsToken,
      catalog: config.catalogToken,
      reservations: config.reservationsToken,
    });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<WithCaller>();
    const caller = this.identify(req);
    const allowed =
      (Reflect.getMetadata(CALLERS, context.getHandler()) as ServiceName[] | undefined) ?? (['organizations'] as const);
    if (!allowed.includes(caller)) throw forbiddenService();
    req.serviceCaller = caller;
    return true;
  }
}

export const ServiceCaller = createParamDecorator((_: unknown, context: ExecutionContext): ServiceName => {
  const caller = context.switchToHttp().getRequest<WithCaller>().serviceCaller;
  if (!caller) throw forbiddenService();
  return caller;
});
