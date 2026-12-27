import { Module } from '@nestjs/common';
import { ActivationsModule } from '../activations/activations.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { LegalTextsController } from './legal-texts.controller.js';
import { LegalTextsService } from './legal-texts.service.js';
import { PanelController } from './panel.controller.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [SessionsModule, ActivationsModule, ActivityModule],
  controllers: [PanelController, StaffController, RolesController, LegalTextsController],
  providers: [StaffService, RolesService, LegalTextsService],
})
export class StaffModule {}
