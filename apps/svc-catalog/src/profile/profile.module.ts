import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from '../access/company-access.guard.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { ProfileController, StaffProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  controllers: [ProfileController, StaffProfileController],
  providers: [ProfileService, CompanyAccessGuard, OrganizationsClient],
})
export class ProfileModule {}
