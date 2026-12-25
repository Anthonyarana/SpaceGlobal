// R2 T188: /companies/{id}/establishments (organizations-api.yaml).
import { Body, Controller, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  type Establishment,
  type EstablishmentInput,
  establishmentInputSchema,
  type EstablishmentUpdate,
  establishmentUpdateSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { MembershipGuard } from '../team/membership.guard.js';
import { EstablishmentsService } from './establishments.service.js';

@Controller('companies/:companyId/establishments')
@UseGuards(SessionGuard, MembershipGuard)
export class EstablishmentsController {
  constructor(private readonly establishments: EstablishmentsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Param('companyId') companyId: string): Promise<Establishment[]> {
    return this.establishments.list(companyId);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(establishmentInputSchema)) body: EstablishmentInput,
  ): Promise<Establishment> {
    return this.establishments.create(session.userId, companyId, body);
  }

  @Patch(':establishmentId')
  @Header('Cache-Control', 'no-store')
  update(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('establishmentId') id: string,
    @Body(new ZodValidationPipe(establishmentUpdateSchema)) body: EstablishmentUpdate,
  ): Promise<Establishment> {
    return this.establishments.update(session.userId, companyId, id, body);
  }
}
