import { Module } from '@nestjs/common';
import { MembershipGuard } from '../team/membership.guard.js';
import { AttemptLimitService } from './attempt-limit.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesService } from './companies.service.js';
import { CompanyCrypto } from './company-crypto.js';

@Module({
  controllers: [CompaniesController],
  providers: [CompaniesService, CompanyCrypto, AttemptLimitService, MembershipGuard],
})
export class CompaniesModule {}
