// R3 T435: /resources/{resourceId}/schedule y /blocks (reservations-api.yaml).
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import {
  type Block,
  type BlockInput,
  blockInputSchema,
  type BlockList,
  type ResourceAccess,
  type Schedule,
  type ScheduleInput,
  scheduleInputSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { Access, ChangesSchedule, ResourceAccessGuard } from '../access/resource-access.guard.js';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { BlocksService } from './blocks.service.js';
import { SchedulesService } from './schedules.service.js';

@Controller('resources/:resourceId')
@UseGuards(SessionGuard, ResourceAccessGuard)
export class SchedulesController {
  constructor(
    private readonly schedules: SchedulesService,
    private readonly blocks: BlocksService,
  ) {}

  @Get('schedule')
  @Header('Cache-Control', 'no-store')
  schedule(@Param('resourceId') resourceId: string, @Access() access: ResourceAccess): Promise<Schedule> {
    return this.schedules.get(resourceId, access.timeZone);
  }

  @Put('schedule')
  @ChangesSchedule()
  @Header('Cache-Control', 'no-store')
  replace(
    @Param('resourceId') resourceId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: ResourceAccess,
    @Body(new ZodValidationPipe(scheduleInputSchema)) body: ScheduleInput,
  ): Promise<Schedule> {
    return this.schedules.replace(resourceId, session.userId, access, body);
  }

  @Get('blocks')
  @Header('Cache-Control', 'no-store')
  list(@Param('resourceId') resourceId: string, @Access() access: ResourceAccess): Promise<BlockList> {
    return this.blocks.list(resourceId, access.timeZone);
  }

  @Post('blocks')
  @ChangesSchedule()
  @Header('Cache-Control', 'no-store')
  block(
    @Param('resourceId') resourceId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: ResourceAccess,
    @Body(new ZodValidationPipe(blockInputSchema)) body: BlockInput,
  ): Promise<Block> {
    return this.blocks.create(resourceId, session.userId, access, body);
  }

  @Delete('blocks/:blockId')
  @ChangesSchedule()
  @HttpCode(204)
  cancel(
    @Param('resourceId') resourceId: string,
    @Param('blockId') blockId: string,
    @CurrentSession() session: VerifiedSession,
  ): Promise<void> {
    return this.blocks.cancel(resourceId, blockId, session.userId);
  }
}
