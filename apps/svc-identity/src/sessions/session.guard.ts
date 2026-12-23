// T028: protección de rutas privadas (FR-014). Sin una sesión vigente responde 401 con formato RFC 9457.
// Uso:  @UseGuards(SessionGuard)  y  @CurrentSession() session: ActiveSession
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { Problems } from '../infrastructure/http/problem.js';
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

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const session = await this.sessions.verify(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (!session) throw Problems.unauthenticated();
    req.session = session;
    return true;
  }
}

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext): ActiveSession => {
  const session = context.switchToHttp().getRequest<Request>().session;
  if (!session) throw Problems.unauthenticated();
  return session;
});
