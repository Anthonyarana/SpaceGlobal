import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module.js';
import { PanelController } from './panel.controller.js';

@Module({
  imports: [SessionsModule],
  controllers: [PanelController],
})
export class StaffModule {}
