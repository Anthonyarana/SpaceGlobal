// R4 T561: /internal/refunds, por si el aviso no llegó por Redis (specs/005-reservations/contracts/internal-api.yaml).
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type RefundRequest, refundRequestSchema, type RefundState } from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import { ReservationsCallerGuard } from '../charges/caller.guard.js';
import { RefundsService } from './refunds.service.js';

@Controller('internal/refunds')
@UseGuards(ReservationsCallerGuard)
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refund(@Body(new ZodValidationPipe(refundRequestSchema)) body: RefundRequest): Promise<RefundState> {
    if (!(await this.refunds.refund(body.bookingId, body.reason))) throw Problems.notFound();
    return { status: 'REFUNDED' };
  }
}
