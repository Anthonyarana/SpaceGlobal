// T046: POST /accounts, GET /legal-documents y GET /me (identity-api.yaml).
import { Body, Controller, Get, Header, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { createAccountSchema, type CreateAccount, type LegalDocument, type Me } from '@spaceglobal/contracts';
import { AnyAccount } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { LegalDocumentsService, toApi } from '../consents/legal-documents.service.js';
import { clientInfo } from '../infrastructure/http/client-info.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { sessionCookie } from '../sessions/session-cookie.js';
import { AllowWithPendingLegal, CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { AccountsService } from './accounts.service.js';

@Controller()
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly legal: LegalDocumentsService,
  ) {}

  /** operationId: listLegalDocuments (FR-005, FR-006). */
  @Get('legal-documents')
  @Header('Cache-Control', 'no-store')
  async listLegalDocuments(): Promise<LegalDocument[]> {
    return (await this.legal.current()).map(toApi);
  }

  /** operationId: createAccount. Crea la cuenta e inicia sesión en la misma respuesta. */
  @Post('accounts')
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async createAccount(
    @Body(new ZodValidationPipe(createAccountSchema)) body: CreateAccount,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Me> {
    const { me, session } = await this.accounts.register(body, clientInfo(req));
    res.setHeader('Set-Cookie', sessionCookie(session.token, session.expiresAt, session.createdAt));
    return me;
  }

  /** operationId: getMe (FR-018, FR-023). Solo los datos de quien tiene la sesión. */
  @Get('me')
  @AnyAccount()
  @AllowWithPendingLegal()
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'no-store')
  getMe(@CurrentSession() session: ActiveSession): Promise<Me> {
    return this.accounts.me(session.userId);
  }
}
