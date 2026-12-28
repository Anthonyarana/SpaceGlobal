// R3 T435: POST /internal/schedules/summary (internal-api.yaml). El catálogo lo pide al publicar y en la página de una
// oferta: solo tramos y el mayor tiempo seguido, sin bloqueos ni personas.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type ScheduleSummary, type ScheduleSummaryQuery, scheduleSummaryQuerySchema } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CatalogTokenGuard } from './catalog-token.guard.js';
import { SchedulesService } from './schedules.service.js';

@Controller('internal/schedules')
@UseGuards(CatalogTokenGuard)
export class InternalSchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Post('summary')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  summary(@Body(new ZodValidationPipe(scheduleSummaryQuerySchema)) body: ScheduleSummaryQuery): Promise<ScheduleSummary> {
    return this.schedules.summary(body.resourceId);
  }
}
