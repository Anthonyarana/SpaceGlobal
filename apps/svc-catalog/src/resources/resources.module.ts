import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { ImagesModule } from '../images/images.module.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { ResourcePhotosController } from './photos.controller.js';
import { ResourcePhotosService } from './photos.service.js';
import { CategoriesController, ResourcesController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';

@Module({
  imports: [ImagesModule],
  controllers: [CategoriesController, ResourcesController, ResourcePhotosController],
  providers: [ResourcesService, ResourcePhotosService, CompanyAccessGuard, OrganizationsClient],
})
export class ResourcesModule {}
