import { CleanupService } from '../infrastructure/persistence/cleanup.service.js';
import { Module } from '@nestjs/common';
import { CustomerCompaniesController, HistoryController } from '../history/history.controller.js';
import { HistoryService } from '../history/history.service.js';
import { ReviewsController } from '../reviews/reviews.controller.js';
import { ReviewsService } from '../reviews/reviews.service.js';
import { OutboxRelay } from '../events/outbox-relay.js';
import { DocumentsController } from '../documents/documents.controller.js';
import { DocumentsService } from '../documents/documents.service.js';
import { fileStoreProvider } from '../documents/file-store.provider.js';
import { VerificationResetService } from '../documents/verification-reset.service.js';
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
  controllers: [HistoryController, CustomerCompaniesController, ReviewsController, CompaniesController, DocumentsController, VerificationController, EstablishmentsController, TeamController, CompanyInvitationsController, InvitationsController],
  providers: [HistoryService, ReviewsService, OutboxRelay, CompaniesService, CompanyCrypto, AttemptLimitService, MembershipGuard, VerificationService, EstablishmentsService, TeamService, InvitationsService, InvitationLimitGuard, CleanupService, DocumentsService, VerificationResetService, fileStoreProvider],
})
export class CompaniesModule {}
