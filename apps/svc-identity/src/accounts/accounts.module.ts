import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { OriginLimitModule } from '../infrastructure/http/origin-limit.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsRepository } from './accounts.repository.js';
import { AccountsService } from './accounts.service.js';

@Module({
  imports: [ActivityModule, ConsentsModule, OriginLimitModule, SessionsModule],
  controllers: [AccountsController],
  providers: [AccountsRepository, AccountsService],
  exports: [AccountsRepository, AccountsService],
})
export class AccountsModule {}
