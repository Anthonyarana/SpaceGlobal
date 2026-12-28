// R2 T158: operationId verifySessionInternal. Una sesión cerrada o vencida deja de valer de inmediato (FR-010).
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type VerifiedSession, type VerifySession, verifySessionSchema } from '@spaceglobal/contracts';
import { Problems } from '../infrastructure/http/problem.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { SessionService } from '../sessions/session.service.js';
import { AllowServices, ServiceTokenGuard } from './service-token.guard.js';

@Controller('internal/sessions')
@UseGuards(ServiceTokenGuard)
export class InternalSessionsController {
  constructor(private readonly sessions: SessionService) {}

  @Post('verify')
  @AllowServices('organizations', 'catalog', 'reservations')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async verify(@Body(new ZodValidationPipe(verifySessionSchema)) body: VerifySession): Promise<VerifiedSession> {
    const session = await this.sessions.verify(body.sessionToken);
    if (!session) throw Problems.unauthenticated();
    return {
      userId: session.userId,
      countryRequired: session.countryRequired,
      legalPending: session.legalPending,
      expiresAt: session.expiresAt.toISOString(),
      accountType: session.accountType,
      permissions: session.permissions,
    };
  }
}
