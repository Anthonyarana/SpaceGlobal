import { CleanupService } from '../infrastructure/persistence/cleanup.service.js';
import { Module } from '@nestjs/common';
import { EstablishmentsController } from '../establishments/establishments.controller.js';
import { EstablishmentsService } from '../establishments/establishments.service.js';
import { InvitationLimitGuard } from '../invitations/invitation-limit.js';
import { CompanyInvitationsController, InvitationsController } from '../invitations/invitations.controller.js';
import { InvitationsService } from '../invitations/invitations.service.js';
import { MembershipGuard } from '../team/membership.guard.js';
import { TeamController } from '../team/team.controller.js';
import { TeamService } from '../team/team.service.js';
import { VerificationController } from '../verification/verification.controller.js';
import { VerificationService } from '../verification/verification.service.js';
import { AttemptLimitService } from './attempt-limit.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesService } from './companies.service.js';
import { CompanyCrypto } from './company-crypto.js';

@Module({
  controllers: [CompaniesController, VerificationController, EstablishmentsController, TeamController, CompanyInvitationsController, InvitationsController],
  providers: [CompaniesService, CompanyCrypto, AttemptLimitService, MembershipGuard, VerificationService, EstablishmentsService, TeamService, InvitationsService, InvitationLimitGuard, CleanupService],
})
export class CompaniesModule {}
