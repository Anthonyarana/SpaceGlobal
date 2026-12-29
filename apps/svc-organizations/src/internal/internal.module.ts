import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { InternalCatalogController } from './internal-catalog.controller.js';
import { InternalReservationsController } from './internal-reservations.controller.js';
import { CatalogTokenGuard, ReservationsTokenGuard } from './service-token.guard.js';

@Module({
  controllers: [InternalCatalogController, InternalReservationsController],
  providers: [InternalListener, CatalogTokenGuard, ReservationsTokenGuard],
})
export class InternalModule {}
