// R2 T162: protege las rutas privadas preguntando a identidad en cada petición, así una sesión cerrada deja de
// servir de inmediato (FR-010). Una cuenta sin país no puede usar lo privado (FR-007; research.md §11).
// Uso:  @UseGuards(SessionGuard)  y  @CurrentSession() session: VerifiedSession
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable } from '@nestjs/common';
import { LocationProblemCode, type VerifiedSession } from '@spaceglobal/contracts';
import { ProblemException, Problems, readCookie, SESSION_COOKIE } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { IdentityClient } from './identity-client.js';

type WithSession = Request & { verifiedSession?: VerifiedSession };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly identity: IdentityClient) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WithSession>();
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const session = token ? await this.identity.verifySession(token) : null;
    if (!session) throw Problems.unauthenticated();
    if (session.countryRequired) {
      throw new ProblemException({
        status: 403,
        code: LocationProblemCode.COUNTRY_REQUIRED,
        title: 'Elige tu país para continuar',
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
