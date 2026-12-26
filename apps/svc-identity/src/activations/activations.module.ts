import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module.js';
import { OriginLimitModule } from '../infrastructure/http/origin-limit.module.js';
import { ActivationService } from './activation.service.js';
import { ActivationsController } from './activations.controller.js';

@Module({
  imports: [ActivityModule, OriginLimitModule],
  controllers: [ActivationsController],
  providers: [ActivationService],
  exports: [ActivationService],
})
export class ActivationsModule {}
