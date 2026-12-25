// R2 T181: GET /companies/{id}/verification (organizations-api.yaml).
import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import type { CompanyRole, Verification, VerifiedSession } from '@spaceglobal/contracts';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { MembershipGuard, MyRole } from '../team/membership.guard.js';
import { VerificationService } from './verification.service.js';

@Controller('companies/:companyId/verification')
@UseGuards(SessionGuard, MembershipGuard)
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @MyRole() role: CompanyRole,
  ): Promise<Verification> {
    return this.verification.get(session.userId, companyId, role);
  }
}
