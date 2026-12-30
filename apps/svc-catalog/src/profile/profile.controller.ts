// R3 T406: /companies/{companyId}/profile y la vista del personal (catalog-api.yaml).
import { Body, Controller, Get, Header, Param, Put, UseGuards } from '@nestjs/common';
import {
  type Profile,
  type ProfileUpdate,
  profileUpdateSchema,
  type StaffProfile,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { Problems, RequirePermission, ZodValidationPipe } from '@spaceglobal/service-kit';
import { ChangesPublicName, CompanyAccessGuard } from '../access/company-access.guard.js';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { ProfileService } from './profile.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('companies/:companyId/profile')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Param('companyId') companyId: string): Promise<Profile> {
    return this.profiles.get(companyId);
  }

  @Put()
  @ChangesPublicName()
  @Header('Cache-Control', 'no-store')
  rename(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(profileUpdateSchema)) body: ProfileUpdate,
  ): Promise<Profile> {
    return this.profiles.rename(session.userId, companyId, body);
  }
}

@Controller('staff/companies/:companyId/profile')
@UseGuards(SessionGuard)
export class StaffProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @RequirePermission('NEGOCIOS_VER')
  @Header('Cache-Control', 'no-store')
  get(@Param('companyId') companyId: string): Promise<StaffProfile> {
    if (!UUID.test(companyId)) throw Problems.notFound();
    return this.profiles.forStaff(companyId);
  }
}
