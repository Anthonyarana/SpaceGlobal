// R2 T158: solo entra quien presenta el token de servicio. Se comparan huellas, en tiempo constante.
import { createHash, timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import { isInternalRequest } from './internal-listener.js';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

@Injectable()
export class ServiceTokenGuard implements CanActivate {
  private readonly expected: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.expected = digest(`Bearer ${config.organizationsToken}`);
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (isInternalRequest(req) && timingSafeEqual(digest(req.headers.authorization ?? ''), this.expected)) return true;
    throw new ProblemException({ status: 403, code: 'SERVICE_TOKEN_INVALID', title: 'No autorizado' });
  }
}
