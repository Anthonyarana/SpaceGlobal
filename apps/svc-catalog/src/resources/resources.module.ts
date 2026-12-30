import { Module } from '@nestjs/common';
import { ChangePermission, InternalListener, LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { OffersController } from '../offers/offers.controller.js';
import { OffersService } from '../offers/offers.service.js';
import { PublicController } from '../public/public.controller.js';
import { BookingService } from '../public/booking.service.js';
import { InternalOffersController } from '../public/internal-offers.controller.js';
import { PublicService } from '../public/public.service.js';
import { ReservationsClient } from '../reservations-client/reservations-client.js';
import { ImagesModule } from '../images/images.module.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { InternalResourcesController } from './internal-resources.controller.js';
import { InventoryService } from './inventory.service.js';
import { ReservationsTokenGuard } from './reservations-token.guard.js';
import { ResourcePhotosController } from './photos.controller.js';
import { ResourcePhotosService } from './photos.service.js';
import { CategoriesController, MovementsController, ResourcesController, UnitsController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';
import { UnitsService } from './units.service.js';

@Module({
  imports: [ImagesModule],
  controllers: [
    CategoriesController,
    ResourcesController,
    ResourcePhotosController,
    UnitsController,
    MovementsController,
    InternalResourcesController,
    InternalOffersController,
    OffersController,
    PublicController,
  ],
  providers: [
    ResourcesService,
    ResourcePhotosService,
    CompanyAccessGuard,
    OrganizationsClient,
    UnitsService,
    InventoryService,
    ReservationsTokenGuard,
    InternalListener,
    OffersService,
    PublicService,
    BookingService,
    ReservationsClient,
    {
      provide: ChangePermission,
      useFactory: (config: AppConfig, logger: Logger) => new ChangePermission(config.reservations, logger),
      inject: [APP_CONFIG, LOGGER],
    },
  ],
})
export class ResourcesModule {}
