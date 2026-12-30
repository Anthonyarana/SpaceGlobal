import { Module } from '@nestjs/common';
import { ReservationsCallerGuard } from '../charges/caller.guard.js';
import { RefundsConsumer } from './refunds-consumer.js';
import { RefundsController } from './refunds.controller.js';
import { RefundsService } from './refunds.service.js';

@Module({
  controllers: [RefundsController],
  providers: [RefundsService, RefundsConsumer, ReservationsCallerGuard],
})
export class RefundsModule {}
