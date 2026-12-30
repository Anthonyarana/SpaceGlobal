// R4 T534: POST /internal/changes/{version,prepare,finish} (internal-api.yaml). Solo en la red de Docker.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  type ChangeFinish,
  changeFinishSchema,
  type ChangeRequest,
  changeRequestSchema,
  type ChangeVersionQuery,
  changeVersionQuerySchema,
} from '@spaceglobal/contracts';
import { ProblemException, ZodValidationPipe } from '@spaceglobal/service-kit';
import { Caller, type ChangeCaller, ChangeCallerGuard } from './caller.guard.js';
import { ChangesService } from './changes.service.js';

/** El catálogo cambia recursos; organizaciones, establecimientos. */
function assertOwn(caller: ChangeCaller, scope: object): void {
  if (caller !== ('resourceId' in scope ? 'catalog' : 'organizations')) {
    throw new ProblemException({ status: 403, code: 'SERVICE_TOKEN_INVALID', title: 'No autorizado' });
  }
}

@Controller('internal/changes')
@UseGuards(ChangeCallerGuard)
export class ChangesController {
  constructor(private readonly changes: ChangesService) {}

  @Post('version')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async version(
    @Caller() caller: ChangeCaller,
    @Body(new ZodValidationPipe(changeVersionQuerySchema)) body: ChangeVersionQuery,
  ): Promise<{ version: number }> {
    assertOwn(caller, body.scope);
    return { version: await this.changes.version(body.scope.resourceId) };
  }

  @Post('prepare')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async prepare(
    @Caller() caller: ChangeCaller,
    @Body(new ZodValidationPipe(changeRequestSchema)) body: ChangeRequest,
  ): Promise<{ changeId: string }> {
    assertOwn(caller, body.scope);
    return { changeId: await this.changes.prepare(body) };
  }

  @Post('finish')
  @HttpCode(204)
  finish(@Body(new ZodValidationPipe(changeFinishSchema)) body: ChangeFinish): Promise<void> {
    return this.changes.finish(body);
  }
}
