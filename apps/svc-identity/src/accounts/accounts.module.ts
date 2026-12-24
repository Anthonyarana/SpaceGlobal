import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { OriginLimitModule } from '../infrastructure/http/origin-limit.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsRepository } from './accounts.repository.js';
import { AccountLimitService } from './account-limit.service.js';
import { AccountsService } from './accounts.service.js';
import { CountryRequiredGuard } from './country-required.guard.js';
import { CredentialsService } from './credentials.service.js';
import { MeController } from './me.controller.js';
import { MeService } from './me.service.js';

@Module({
  imports: [ActivityModule, ConsentsModule, OriginLimitModule, SessionsModule],
  controllers: [AccountsController, MeController],
  providers: [AccountsRepository, AccountsService, MeService, CredentialsService, AccountLimitService, CountryRequiredGuard],
  exports: [AccountsRepository, AccountsService],
})
export class AccountsModule {}
