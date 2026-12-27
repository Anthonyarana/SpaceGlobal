// R3 T404 (como en svc-organizations): protege las rutas privadas preguntando a identidad en cada petición, así una sesión cerrada deja de
// servir de inmediato (FR-010 de R1). Una cuenta sin país no puede usar lo privado.
// R2B T306: el tipo de cuenta y los permisos llegan de identidad en cada petición; sin marca, solo clientes.
// Uso:  @UseGuards(SessionGuard)  y  @CurrentSession() session: VerifiedSession
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LegalProblemCode, LocationProblemCode, type VerifiedSession } from '@spaceglobal/contracts';
import {
  ACCESS_RULE,
  type AccessRule,
  assertAccess,
  isStaffRule,
  ProblemException,
  Problems,
  readCookie,
  SESSION_COOKIE,
} from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { IdentityClient } from './identity-client.js';

type WithSession = Request & { verifiedSession?: VerifiedSession };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly identity: IdentityClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WithSession>();
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const session = token ? await this.identity.verifySession(token) : null;
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Una ruta con permiso no delata que existe (FR-005).
    if (!session) throw isStaffRule(rule) ? Problems.notFound() : Problems.unauthenticated();
    assertAccess(rule, session);
    if (session.accountType === 'CUSTOMER' && session.countryRequired) {
      throw new ProblemException({
        status: 403,
        code: LocationProblemCode.COUNTRY_REQUIRED,
        title: 'Elige tu país para continuar',
      });
    }
    // Con términos o aviso pendientes no se usa nada de este servicio (FR-041).
    if (session.accountType === 'CUSTOMER' && session.legalPending) {
      throw new ProblemException({
        status: 403,
        code: LegalProblemCode.LEGAL_ACCEPTANCE_REQUIRED,
        title: 'Acepta los textos vigentes para continuar',
      });
    }
    req.verifiedSession = session;
    return true;
  }
}

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext): VerifiedSession => {
  const session = context.switchToHttp().getRequest<WithSession>().verifiedSession;
  if (!session) throw Problems.unauthenticated();
  return session;
});
