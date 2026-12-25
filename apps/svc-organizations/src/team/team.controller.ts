// R2 T194: /companies/{id}/members y /companies/{id}/membership/leave (organizations-api.yaml).
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { type CompanyRole, type Member, type RoleChange, roleChangeSchema, type VerifiedSession } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { AdministratorOnly, MembershipGuard, MyRole } from './membership.guard.js';
import { TeamService } from './team.service.js';

@Controller('companies/:companyId')
@UseGuards(SessionGuard, MembershipGuard)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('members')
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @MyRole() role: CompanyRole,
  ): Promise<Member[]> {
    return this.team.list(session.userId, companyId, role);
  }

  @Patch('members/:memberId')
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  changeRole(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('memberId') memberId: string,
    @Body(new ZodValidationPipe(roleChangeSchema)) body: RoleChange,
  ): Promise<Member> {
    return this.team.changeRole(session.userId, companyId, memberId, body);
  }

  @Delete('members/:memberId')
  @AdministratorOnly()
  @HttpCode(204)
  remove(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('memberId') memberId: string,
  ): Promise<void> {
    return this.team.remove(session.userId, companyId, memberId);
  }

  @Post('membership/leave')
  @HttpCode(204)
  leave(@CurrentSession() session: VerifiedSession, @Param('companyId') companyId: string): Promise<void> {
    return this.team.leave(session.userId, companyId);
  }
}
