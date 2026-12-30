import { Module } from '@nestjs/common';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import { FinanceClient } from '../finance-client/finance-client.js';
import { ChangeCallerGuard } from '../changes/caller.guard.js';
import { ChangesController } from '../changes/changes.controller.js';
import { ChangesService } from '../changes/changes.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { CatalogTokenGuard } from '../schedules/catalog-token.guard.js';
import { AvailabilityService } from './availability.service.js';
import { BookingsController } from './bookings.controller.js';
import { HoldsService } from './holds.service.js';
import { InternalAvailabilityController } from './internal-availability.controller.js';
import { MyBookingsService } from './my-bookings.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceivedController } from './received.controller.js';
import { ReceivedService } from './received.service.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';
import { StaffController } from './staff.controller.js';
import { RefundsRelay } from '../refunds/refunds-relay.js';
import { SuspensionConsumer } from '../suspensions/suspension-consumer.js';
import { SuspensionsService } from '../suspensions/suspensions.service.js';

@Module({
  controllers: [
    SettingsController,
    InternalAvailabilityController,
    BookingsController,
    ReceivedController,
    ChangesController,
    StaffController,
  ],
  providers: [
    SettingsService,
    AvailabilityService,
    HoldsService,
    MyBookingsService,
    PaymentsService,
    ReceivedService,
    FinanceClient,
    OrganizationsClient,
    CatalogClient,
    CatalogTokenGuard,
    ChangesService,
    ChangeCallerGuard,
    SuspensionsService,
    SuspensionConsumer,
    RefundsRelay,
  ],
})
export class BookingModule {}
