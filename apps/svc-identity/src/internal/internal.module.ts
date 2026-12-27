import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { InternalListener } from './internal-listener.js';
import { InternalSessionsController } from './internal-sessions.controller.js';
import { InternalUsersController } from './internal-users.controller.js';
import { ServiceTokenGuard } from './service-token.guard.js';

@Module({
  imports: [ActivityModule, ConsentsModule, SessionsModule, StaffModule],
  controllers: [InternalSessionsController, InternalUsersController],
  providers: [InternalListener, ServiceTokenGuard],
})
export class InternalModule {}
