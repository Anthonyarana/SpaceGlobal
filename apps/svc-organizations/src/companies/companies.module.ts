import { Module } from '@nestjs/common';
import { MembershipGuard } from '../team/membership.guard.js';
import { VerificationController } from '../verification/verification.controller.js';
import { VerificationService } from '../verification/verification.service.js';
import { AttemptLimitService } from './attempt-limit.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesService } from './companies.service.js';
import { CompanyCrypto } from './company-crypto.js';

@Module({
  controllers: [CompaniesController, VerificationController],
  providers: [CompaniesService, CompanyCrypto, AttemptLimitService, MembershipGuard, VerificationService],
})
export class CompaniesModule {}
