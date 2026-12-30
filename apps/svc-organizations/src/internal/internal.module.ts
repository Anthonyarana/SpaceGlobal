import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { ActivityModule } from '../activity/activity.module.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { InternalCatalogController } from './internal-catalog.controller.js';
import { InternalReservationsController } from './internal-reservations.controller.js';
import { CatalogTokenGuard, ReservationsTokenGuard } from './service-token.guard.js';

@Module({
  imports: [ActivityModule],
  controllers: [InternalCatalogController, InternalReservationsController],
  providers: [InternalListener, CatalogTokenGuard, ReservationsTokenGuard, CompanyCrypto],
})
export class InternalModule {}
