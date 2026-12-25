// R2 T206: rutas de invitaciones (organizations-api.yaml). El valor del enlace llega solo en el cuerpo, nunca en la
// dirección, y ninguna respuesta se guarda en caché.
import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  type CompanySummary,
  type CreatedInvitation,
  type Invitation,
  type InvitationInput,
  invitationInputSchema,
  type InvitationPreview,
  type InvitationToken,
  invitationTokenSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { AdministratorOnly, MembershipGuard } from '../team/membership.guard.js';
import { InvitationLimitGuard } from './invitation-limit.js';
import { InvitationsService } from './invitations.service.js';

@Controller('companies/:companyId/invitations')
@UseGuards(SessionGuard, MembershipGuard)
export class CompanyInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  list(@CurrentSession() session: VerifiedSession, @Param('companyId') companyId: string): Promise<Invitation[]> {
    return this.invitations.list(session.userId, companyId);
  }

  @Post()
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(invitationInputSchema)) body: InvitationInput,
  ): Promise<CreatedInvitation> {
    return this.invitations.create(session.userId, companyId, body);
  }

  @Post(':invitationId/cancel')
  @AdministratorOnly()
  @HttpCode(204)
  cancel(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    return this.invitations.cancel(session.userId, companyId, invitationId);
  }
}

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  /** No exige sesión. */
  @Post('preview')
  @UseGuards(InvitationLimitGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  preview(@Body(new ZodValidationPipe(invitationTokenSchema)) body: InvitationToken): Promise<InvitationPreview> {
    return this.invitations.preview(body.token);
  }

  @Post('accept')
  @UseGuards(InvitationLimitGuard, SessionGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  accept(
    @CurrentSession() session: VerifiedSession,
    @Body(new ZodValidationPipe(invitationTokenSchema)) body: InvitationToken,
  ): Promise<CompanySummary> {
    return this.invitations.accept(session.userId, body.token);
  }

  @Post('reject')
  @UseGuards(InvitationLimitGuard, SessionGuard)
  @HttpCode(204)
  reject(
    @CurrentSession() session: VerifiedSession,
    @Body(new ZodValidationPipe(invitationTokenSchema)) body: InvitationToken,
  ): Promise<void> {
    return this.invitations.reject(session.userId, body.token);
  }
}
