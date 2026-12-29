import { Module } from '@nestjs/common';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { CatalogTokenGuard } from '../schedules/catalog-token.guard.js';
import { AvailabilityService } from './availability.service.js';
import { BookingsController } from './bookings.controller.js';
import { HoldsService } from './holds.service.js';
import { InternalAvailabilityController } from './internal-availability.controller.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Module({
  controllers: [SettingsController, InternalAvailabilityController, BookingsController],
  providers: [SettingsService, AvailabilityService, HoldsService, OrganizationsClient, CatalogClient, CatalogTokenGuard],
})
export class BookingModule {}
