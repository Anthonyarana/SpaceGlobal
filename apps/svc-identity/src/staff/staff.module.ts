import { Module } from '@nestjs/common';
import { ActivationsModule } from '../activations/activations.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';
import { HistoryController } from './history.controller.js';
import { HistoryService } from './history.service.js';
import { LegalTextsController } from './legal-texts.controller.js';
import { LegalTextsService } from './legal-texts.service.js';
import { PanelController } from './panel.controller.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';
import { StaffController } from './staff.controller.js';
import { StaffRolesService } from './staff-roles.service.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [SessionsModule, ActivationsModule, ActivityModule],
  controllers: [PanelController, StaffController, RolesController, LegalTextsController, CustomersController, HistoryController],
  providers: [StaffService, RolesService, LegalTextsService, CustomersService, HistoryService, StaffRolesService],
  exports: [StaffRolesService],
})
export class StaffModule {}
