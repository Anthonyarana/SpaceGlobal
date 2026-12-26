import { Module } from '@nestjs/common';
import { ActivationsModule } from '../activations/activations.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { PanelController } from './panel.controller.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [SessionsModule, ActivationsModule, ActivityModule],
  controllers: [PanelController, StaffController],
  providers: [StaffService],
})
export class StaffModule {}
