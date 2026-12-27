// T028: protección de rutas privadas (FR-014). Sin una sesión vigente responde 401 con formato RFC 9457.
// R2B T306: además decide quién pasa (service-kit, access.ts): sin marca, solo clientes.
// Uso:  @UseGuards(SessionGuard)  y  @CurrentSession() session: ActiveSession
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { LegalProblemCode } from '@spaceglobal/contracts';
import { Reflector } from '@nestjs/core';
import { ACCESS_RULE, type AccessRule, assertAccess, isStaffRule } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { readCookie, SESSION_COOKIE } from './session-cookie.js';
import { type ActiveSession, SessionService } from './session.service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: ActiveSession;
    }
  }
}

const ALLOWED_PENDING = 'allowWithPendingLegal';
export const AllowWithPendingLegal = () => SetMetadata(ALLOWED_PENDING, true);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const session = await this.sessions.verify(readCookie(req.headers.cookie, SESSION_COOKIE));
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!session) {
      // Una ruta con permiso no delata que existe (FR-005).
      throw isStaffRule(rule) ? Problems.notFound() : Problems.unauthenticated();
    }
    assertAccess(rule, session);
    // Con textos pendientes solo se puede leerlos, aceptarlos o salir (FR-041). Niega por defecto.
    if (session.legalPending && !this.reflector.get<boolean>(ALLOWED_PENDING, context.getHandler())) {
      throw new ProblemException({
        status: 403,
        code: LegalProblemCode.LEGAL_ACCEPTANCE_REQUIRED,
        title: 'Acepta los textos vigentes para continuar',
      });
    }
    req.session = session;
    return true;
  }
}

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext): ActiveSession => {
  const session = context.switchToHttp().getRequest<Request>().session;
  if (!session) throw Problems.unauthenticated();
  return session;
});
