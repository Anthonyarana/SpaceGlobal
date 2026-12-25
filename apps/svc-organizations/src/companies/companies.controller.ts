// R2 T175: /companies (organizations-api.yaml). En pantalla se les llama "negocios".
import { Body, Controller, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  type Company,
  type CompanyInput,
  companyInputSchema,
  type CompanyRole,
  type CompanySummary,
  type CompanyUpdate,
  companyUpdateSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { AdministratorOnly, MembershipGuard, MyRole } from '../team/membership.guard.js';
import { CompaniesService } from './companies.service.js';

@Controller('companies')
@UseGuards(SessionGuard)
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentSession() session: VerifiedSession): Promise<CompanySummary[]> {
    return this.companies.list(session.userId);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  register(
    @CurrentSession() session: VerifiedSession,
    @Body(new ZodValidationPipe(companyInputSchema)) body: CompanyInput,
  ): Promise<Company> {
    return this.companies.register(session.userId, body);
  }

  @Get(':companyId')
  @UseGuards(MembershipGuard)
  @Header('Cache-Control', 'no-store')
  get(@Param('companyId') companyId: string, @MyRole() role: CompanyRole): Promise<Company> {
    return this.companies.get(companyId, role);
  }

  @Patch(':companyId')
  @UseGuards(MembershipGuard)
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  update(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(companyUpdateSchema)) body: CompanyUpdate,
  ): Promise<Company> {
    return this.companies.update(session.userId, companyId, body);
  }
}
