// R4 T534: a pedir permiso solo entran catálogo y organizaciones, cada uno con su token, y cada uno sobre lo suyo.
import { type CanActivate, createParamDecorator, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { serviceCallers } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

export type ChangeCaller = 'catalog' | 'organizations';
type Called = Request & { caller?: ChangeCaller };

@Injectable()
export class ChangeCallerGuard implements CanActivate {
  private readonly identify: (req: Request) => ChangeCaller;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.identify = serviceCallers<ChangeCaller>({
      catalog: config.catalogCallerToken,
      organizations: config.organizationsCallerToken,
    });
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Called>();
    request.caller = this.identify(request);
    return true;
  }
}

export const Caller = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Called>().caller!,
);
