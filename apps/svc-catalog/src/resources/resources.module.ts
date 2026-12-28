import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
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
  ],
  providers: [ResourcesService, ResourcePhotosService, CompanyAccessGuard, OrganizationsClient, UnitsService, InventoryService, ReservationsTokenGuard, InternalListener],
})
export class ResourcesModule {}
