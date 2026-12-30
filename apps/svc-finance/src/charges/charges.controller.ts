// R4 T541: /internal/charges (specs/005-reservations/contracts/internal-api.yaml).
import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { type ChargeRequest, chargeRequestSchema, type ChargeState } from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import { z } from 'zod';
import { ReservationsCallerGuard } from './caller.guard.js';
import { ChargesService } from './charges.service.js';

const booking = (value: string) => {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw Problems.notFound();
  return parsed.data.toLowerCase();
};

@Controller('internal/charges')
@UseGuards(ReservationsCallerGuard)
export class ChargesController {
  constructor(private readonly charges: ChargesService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  charge(@Body(new ZodValidationPipe(chargeRequestSchema)) body: ChargeRequest): Promise<ChargeState> {
    return this.charges.charge(body);
  }

  @Post(':bookingId/close')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  close(@Param('bookingId') bookingId: string): Promise<ChargeState> {
    return this.charges.close(booking(bookingId));
  }

  @Get(':bookingId')
  @Header('Cache-Control', 'no-store')
  state(@Param('bookingId') bookingId: string): Promise<ChargeState> {
    return this.charges.state(booking(bookingId));
  }
}
