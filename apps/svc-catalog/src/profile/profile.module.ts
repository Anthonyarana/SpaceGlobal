import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { LogoController } from '../images/logo.controller.js';
import { CleanupService } from '../images/cleanup.service.js';
import { LogoService } from '../images/logo.service.js';
import { photoStoreProvider } from '../images/photo-store.provider.js';
import { ProfileController, StaffProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  controllers: [ProfileController, StaffProfileController, LogoController],
  providers: [ProfileService, LogoService, CleanupService, photoStoreProvider, CompanyAccessGuard, OrganizationsClient],
})
export class ProfileModule {}
