// R2B fase 6 (organizations-api-r2b.yaml). Solo personal con el permiso; a los demás, 404 (FR-005).
import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import {
  type ActivityList,
  type CompanyActivityQuery,
  companyActivityQuerySchema,
  type CustomerCompanies,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { Problems, RequirePermission, ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { HistoryService } from './history.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('reviews-activity')
@UseGuards(SessionGuard)
@RequirePermission('HISTORIAL_VER')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: VerifiedSession,
    @Query(new ZodValidationPipe(companyActivityQuerySchema)) query: CompanyActivityQuery,
  ): Promise<ActivityList> {
    return this.history.list(session.userId, query);
  }
}

/** Para la búsqueda de clientes: identidad no sabe de negocios. */
@Controller('customers')
@UseGuards(SessionGuard)
@RequirePermission('CLIENTES_BLOQUEAR')
export class CustomerCompaniesController {
  constructor(private readonly history: HistoryService) {}

  @Get(':userId/companies')
  @Header('Cache-Control', 'no-store')
  companies(@Param('userId') userId: string): Promise<CustomerCompanies> {
    if (!UUID.test(userId)) throw Problems.notFound();
    return this.history.companiesOf(userId);
  }
}
