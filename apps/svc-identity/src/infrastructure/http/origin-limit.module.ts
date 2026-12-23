import { Module } from '@nestjs/common';
import { OriginLimitService } from './origin-limit.service.js';

@Module({
  providers: [OriginLimitService],
  exports: [OriginLimitService],
})
export class OriginLimitModule {}
