import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { ReservationsCallerGuard } from './caller.guard.js';
import { ChargesController } from './charges.controller.js';
import { ChargesService } from './charges.service.js';
import { PaymentGateway, SimulatedGateway } from './gateway.js';

@Module({
  controllers: [ChargesController],
  providers: [InternalListener, ChargesService, ReservationsCallerGuard, { provide: PaymentGateway, useClass: SimulatedGateway }],
})
export class ChargesModule {}
