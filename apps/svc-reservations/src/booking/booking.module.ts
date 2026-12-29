import { Module } from '@nestjs/common';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { CatalogTokenGuard } from '../schedules/catalog-token.guard.js';
import { AvailabilityService } from './availability.service.js';
import { InternalAvailabilityController } from './internal-availability.controller.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Module({
  controllers: [SettingsController, InternalAvailabilityController],
  providers: [SettingsService, AvailabilityService, OrganizationsClient, CatalogTokenGuard],
})
export class BookingModule {}
