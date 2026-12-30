// R4 T554 (reservations-api.yaml): «Reservas recibidas», solo para quien administra el negocio que ofrece.
import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import {
  type ReceivedDetail,
  type ReceivedList,
  type ReceivedListQuery,
  receivedListQuerySchema,
  type ReceivedSummary,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { ReceivedService } from './received.service.js';

@Controller('companies/:companyId/received')
@UseGuards(SessionGuard)
export class ReceivedController {
  constructor(private readonly received: ReceivedService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @Param('companyId') companyId: string,
    @CurrentSession() session: VerifiedSession,
    @Query(new ZodValidationPipe(receivedListQuerySchema))
    query: ReceivedListQuery,
  ): Promise<ReceivedList> {
    return this.received.list(companyId, session.userId, query);
  }

  // Antes que la del id: «summary» no es una reserva.
  @Get('summary')
  @Header('Cache-Control', 'no-store')
  summary(@Param('companyId') companyId: string, @CurrentSession() session: VerifiedSession): Promise<ReceivedSummary> {
    return this.received.summary(companyId, session.userId);
  }

  @Get(':bookingId')
  @Header('Cache-Control', 'no-store')
  detail(
    @Param('companyId') companyId: string,
    @Param('bookingId') bookingId: string,
    @CurrentSession() session: VerifiedSession,
  ): Promise<ReceivedDetail> {
    return this.received.detail(companyId, session.userId, bookingId);
  }
}
