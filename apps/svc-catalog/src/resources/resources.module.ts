import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { ImagesModule } from '../images/images.module.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { ResourcePhotosController } from './photos.controller.js';
import { ResourcePhotosService } from './photos.service.js';
import { CategoriesController, ResourcesController, UnitsController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';
import { UnitsService } from './units.service.js';

@Module({
  imports: [ImagesModule],
  controllers: [CategoriesController, ResourcesController, ResourcePhotosController, UnitsController],
  providers: [ResourcesService, ResourcePhotosService, CompanyAccessGuard, OrganizationsClient, UnitsService],
})
export class ResourcesModule {}
