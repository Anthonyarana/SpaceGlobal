// R2B fase 3B: /roles (identity-api-r2b.yaml). A quien no tiene el permiso, 404 (FR-005).
import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  type CreateRole,
  createRoleSchema,
  type InternalRoleList,
  type RoleVersion,
  roleVersionSchema,
  type UpdateRole,
  updateRoleSchema,
} from '@spaceglobal/contracts';
import { RequirePermission } from '@spaceglobal/service-kit';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { RolesService } from './roles.service.js';

@Controller('roles')
@UseGuards(SessionGuard)
@RequirePermission('ROLES_ADMINISTRAR')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** También lo usa la pantalla de cuentas: los dos permisos son solo del administrador general. */
  @Get()
  @RequirePermission('CUENTAS_ADMINISTRAR')
  @Header('Cache-Control', 'no-store')
  async list(): Promise<InternalRoleList> {
    return { roles: await this.roles.list() };
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(createRoleSchema)) body: CreateRole,
  ): Promise<{ id: string }> {
    return this.roles.create(session.userId, body);
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRoleSchema)) body: UpdateRole,
  ): Promise<void> {
    await this.roles.update(session.userId, id, body);
  }

  @Post(':id/deactivate')
  @HttpCode(204)
  async deactivate(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(roleVersionSchema)) body: RoleVersion,
  ): Promise<void> {
    await this.roles.setActive(session.userId, id, body.version, false);
  }

  @Post(':id/reactivate')
  @HttpCode(204)
  async reactivate(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(roleVersionSchema)) body: RoleVersion,
  ): Promise<void> {
    await this.roles.setActive(session.userId, id, body.version, true);
  }
}
