// R2B fase 6: GET /staff-activity (identity-api-r2b.yaml). Solo con HISTORIAL_VER; a los demás, 404 (FR-005).
import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { type ActivityList, type ActivityQuery, activityQuerySchema } from '@spaceglobal/contracts';
import { RequirePermission } from '@spaceglobal/service-kit';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { HistoryService } from './history.service.js';

@Controller('staff-activity')
@UseGuards(SessionGuard)
@RequirePermission('HISTORIAL_VER')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodValidationPipe(activityQuerySchema)) query: ActivityQuery,
  ): Promise<ActivityList> {
    return this.history.list(session.userId, query);
  }
}
