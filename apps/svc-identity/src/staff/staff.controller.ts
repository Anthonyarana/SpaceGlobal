// R2B fase 3: /staff (identity-api-r2b.yaml). Solo con CUENTAS_ADMINISTRAR; a los demás, 404 (FR-005).
import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import {
  type ActivationLink,
  type CreateStaff,
  createStaffSchema,
  type DeactivateStaff,
  deactivateStaffSchema,
  type SetStaffRoles,
  setStaffRolesSchema,
  type StaffList,
} from '@spaceglobal/contracts';
import { RequirePermission } from '@spaceglobal/service-kit';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { StaffService } from './staff.service.js';

@Controller('staff')
@UseGuards(SessionGuard)
@RequirePermission('CUENTAS_ADMINISTRAR')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentSession() session: ActiveSession): Promise<StaffList> {
    return { accounts: await this.staff.list(session.userId) };
  }

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(createStaffSchema)) body: CreateStaff,
  ): Promise<ActivationLink & { id: string }> {
    return this.staff.create(session.userId, body);
  }

  @Put(':id/roles')
  @HttpCode(204)
  async roles(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(setStaffRolesSchema)) body: SetStaffRoles,
  ): Promise<void> {
    await this.staff.setRoles(session.userId, id, body.roles);
  }

  @Post(':id/activation-link')
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  link(@CurrentSession() session: ActiveSession, @Param('id') id: string): Promise<ActivationLink> {
    return this.staff.newLink(session.userId, id);
  }

  @Post(':id/deactivate')
  @HttpCode(204)
  async deactivate(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(deactivateStaffSchema)) body: DeactivateStaff,
  ): Promise<void> {
    await this.staff.deactivate(session.userId, id, body.reason);
  }

  @Post(':id/reactivate')
  @HttpCode(204)
  async reactivate(@CurrentSession() session: ActiveSession, @Param('id') id: string): Promise<void> {
    await this.staff.reactivate(session.userId, id);
  }
}
