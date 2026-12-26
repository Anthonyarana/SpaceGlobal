// R2B T310: POST /activations/check y POST /activations (identity-api-r2b.yaml). Públicas: las protege el enlace.
// El valor viaja en el cuerpo, nunca en la dirección, y las dos cuentan para el límite por origen.
import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import {
  activateAccountSchema,
  type ActivateAccount,
  type ActivationPreview,
  checkActivationSchema,
  type CheckActivation,
} from '@spaceglobal/contracts';
import type { Request } from 'express';
import { clientInfo } from '../infrastructure/http/client-info.js';
import { OriginLimitService } from '../infrastructure/http/origin-limit.service.js';
import { Problems } from '../infrastructure/http/problem.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { ActivationService } from './activation.service.js';

@Controller('activations')
export class ActivationsController {
  constructor(
    private readonly activations: ActivationService,
    private readonly limit: OriginLimitService,
  ) {}

  @Post('check')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async check(
    @Body(new ZodValidationPipe(checkActivationSchema)) body: CheckActivation,
    @Req() req: Request,
  ): Promise<ActivationPreview> {
    await this.count(req);
    return this.activations.preview(body.token);
  }

  @Post()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async activate(
    @Body(new ZodValidationPipe(activateAccountSchema)) body: ActivateAccount,
    @Req() req: Request,
  ): Promise<void> {
    await this.count(req);
    await this.activations.activate(body);
  }

  private async count(req: Request): Promise<void> {
    const decision = await this.limit.consume('ACTIVACION', clientInfo(req).ip);
    if (!decision.allowed) throw Problems.tooManyRequests(decision.retryAfterSeconds);
    await this.limit.settle(decision.slot, { refund: false });
  }
}
