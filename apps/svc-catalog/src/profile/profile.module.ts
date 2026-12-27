import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { LogoController } from '../images/logo.controller.js';
import { LogoService } from '../images/logo.service.js';
import { ImagesModule } from '../images/images.module.js';
import { ProfileController, StaffProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  imports: [ImagesModule],
  controllers: [ProfileController, StaffProfileController, LogoController],
  providers: [ProfileService, LogoService, CompanyAccessGuard, OrganizationsClient],
})
export class ProfileModule {}
