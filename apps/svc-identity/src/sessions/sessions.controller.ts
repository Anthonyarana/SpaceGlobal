// T055: POST /sessions y DELETE /sessions/current (identity-api.yaml: createSession, deleteCurrentSession).
// Las dos cambian el estado, así que el OriginGuard global exige un Origin permitido (research.md §5).
import { AnyAccount } from '@spaceglobal/service-kit';
import { Body, Controller, Delete, Header, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { type Login, loginSchema, type Me } from '@spaceglobal/contracts';
import type { Request, Response } from 'express';
import { clientInfo } from '../infrastructure/http/client-info.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { LoginService } from './login.service.js';
import { clearedSessionCookie, sessionCookie } from './session-cookie.js';
import { AllowWithPendingLegal, CurrentSession, SessionGuard } from './session.guard.js';
import type { ActiveSession } from './session.service.js';

@Controller('sessions')
export class SessionsController {
  constructor(private readonly login: LoginService) {}

  /** operationId: createSession (FR-009, FR-010). 200 con los datos propios y la cookie de sesión. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async createSession(
    @Body(new ZodValidationPipe(loginSchema)) body: Login,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Me> {
    const { me, session } = await this.login.login(body, clientInfo(req));
    res.setHeader('Set-Cookie', sessionCookie(session.token, session.expiresAt, session.createdAt));
    return me;
  }

  /** operationId: deleteCurrentSession (FR-012, FR-013). Solo cierra la sesión que hace la petición. */
  @Delete('current')
  @AnyAccount()
  @AllowWithPendingLegal()
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'no-store')
  async deleteCurrentSession(
    @CurrentSession() session: ActiveSession,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.login.logout(session);
    res.setHeader('Set-Cookie', clearedSessionCookie());
  }
}
